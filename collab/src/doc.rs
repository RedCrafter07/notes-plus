use std::collections::{HashMap, HashSet};

use common::io::archive::is_valid_asset_id;
use common::structs::data::{Block, Content, Layer, Meta, NoteData, Page, State};
use serde::de::DeserializeOwned;
use yrs::{
    Array, ArrayRef, Doc, Map, MapRef, Options, ReadTxn, StateVector, Transact, TransactionMut,
    Update, WriteTxn,
    updates::{decoder::Decode, encoder::Encode},
};

use crate::protocol::{AssetInfo, CollabChange, CollabError, LayerDiff};

const ROOT_META: &str = "meta";
const ROOT_PAGE_ORDER: &str = "page_order";
const ROOT_PAGES: &str = "pages";
const ROOT_LAYERS: &str = "layers";
const ROOT_ASSETS: &str = "assets";

fn layer_blocks_key(layer_id: &str) -> String {
    format!("lb:{layer_id}")
}

/// The root array that holds a layer's block IDs in z-order.
fn layer_order_key(layer_id: &str) -> String {
    format!("bo:{layer_id}")
}

fn page_layers_key(page_id: &str) -> String {
    format!("pl:{page_id}")
}

/// Yrs-backed CRDT document representing a collaborative `NoteData`.
///
/// Layout inside `yrs::Doc`:
/// - `meta` (`YMap`): `"json"` -> serialized `Meta`
/// - `page_order` (`YArray`): ordered page IDs
/// - `pages` (`YMap`): `page_id` -> JSON of the `Page` without its layers
/// - `pl:<page_id>` (`YArray`): the page's layer IDs, in order. Kept apart from
///   the page JSON so two peers adding layers to one page both keep theirs.
/// - `layers` (`YMap`): `layer_id` -> JSON of the `Layer` without blocks
/// - `lb:<layer_id>` (`YMap`): `block_id` -> JSON of `Block` (immutable by ID!)
/// - `bo:<layer_id>` (`YArray`): the layer's block IDs in z-order. Blocks are
///   inserted and removed one item at a time, so a stroke costs one insert
///   whatever the size of the layer.
/// - `assets` (`YMap`): asset ID -> JSON of `AssetInfo`. The first registration
///   of an ID stays. The bytes are not in the CRDT.
///
/// Because blocks in RedNotes Plus are immutable (every edit creates a new
/// block ID), concurrent strokes on the same layer write distinct keys in
/// `lb:<layer_id>` and merge deterministically without conflict. Only
/// `LayerDiff`s add or remove blocks of an existing layer. A structural change
/// touches a layer's blocks only when it creates the layer.
///
/// Known limits (not solved here):
/// - A page's or layer's properties are one JSON value per key, so two peers
///   editing the same page's properties at once: the later write wins whole.
/// - A structural change is the sender's whole page list. A page or layer that
///   a remote change added, and that the sender's CRDT already held but its
///   snapshot did not yet show, is removed. The sender's snapshot should carry
///   the page IDs it was based on, so that removals are checked against them.
/// - yrs has no array move. Reordering a page inserts it again, so if another
///   peer deleted that page at the same time, it comes back. Only the pages
///   that are out of place are moved; a reorder moves blocks the same way.
/// - Two peers that insert the same block ID at once leave it twice in `bo:`.
///   Reads show it once, where it first sits.
pub struct CollabDoc {
    doc: Doc,
}

impl CollabDoc {
    pub fn new() -> Self {
        Self {
            doc: Doc::with_options(Options::default()),
        }
    }

    /// Initializes a CRDT document from an existing `NoteData`.
    pub fn from_note(note: &NoteData) -> Result<Self, CollabError> {
        let collab = Self::new();
        collab.replace_note(note)?;
        Ok(collab)
    }

    /// Writes the full `NoteData` into the CRDT (session start). Unlike a
    /// structural change, this makes each layer's blocks match `note` exactly.
    pub fn replace_note(&self, note: &NoteData) -> Result<Vec<u8>, CollabError> {
        let mut txn = self.doc.transact_mut();
        let meta_map = txn.get_or_insert_map(ROOT_META);
        meta_map.insert(&mut txn, "json", serde_json::to_string(&note.meta)?);

        let roots = Roots::get_or_insert(&mut txn);
        write_structure(&mut txn, &roots, &note.content.pages, SeedMode::Replace)?;
        Ok(txn.encode_update_v1())
    }

    /// Applies one committed local gesture (`HistoryManager.onCommit`) and
    /// returns the incremental binary Yrs update to broadcast over gossip.
    pub fn apply_local_change(&self, change: &CollabChange) -> Result<Vec<u8>, CollabError> {
        self.apply_local_change_with_assets(change, &[])
    }

    /// Like `apply_local_change`, and records the attachments the change brings
    /// (see `register_assets`) in the same update. Every entry is checked before
    /// anything is written.
    pub fn apply_local_change_with_assets(
        &self,
        change: &CollabChange,
        assets: &[(String, AssetInfo)],
    ) -> Result<Vec<u8>, CollabError> {
        check_assets(assets)?;
        let mut txn = self.doc.transact_mut();
        let roots = Roots::get_or_insert(&mut txn);

        if let Some(pages) = &change.pages {
            write_structure(&mut txn, &roots, pages, SeedMode::Structure)?;
        }

        for diff in &change.layers {
            apply_layer_diff_to_txn(&mut txn, diff)?;
        }

        write_assets(&mut txn, assets)?;
        Ok(txn.encode_update_v1())
    }

    /// Records attachments in the room's `assets` map. An ID the map already
    /// holds keeps its entry, so the first registration wins on every peer.
    /// Returns the update to broadcast.
    pub fn register_assets(&self, assets: &[(String, AssetInfo)]) -> Result<Vec<u8>, CollabError> {
        check_assets(assets)?;
        let mut txn = self.doc.transact_mut();
        write_assets(&mut txn, assets)?;
        Ok(txn.encode_update_v1())
    }

    /// The attachments in the room, sorted by ID. An entry this version cannot
    /// read (bad JSON, a bad ID, an unknown mime type) is left out, as pages are.
    pub fn asset_manifest(&self) -> Vec<(String, AssetInfo)> {
        let txn = self.doc.transact();
        let Some(map) = txn.get_map(ROOT_ASSETS) else {
            return Vec::new();
        };
        let mut out: Vec<(String, AssetInfo)> = map
            .iter(&txn)
            .filter_map(|(id, raw)| {
                if !is_valid_asset_id(id) {
                    return None;
                }
                let info: AssetInfo = serde_json::from_str(&raw.to_string(&txn)).ok()?;
                info.is_valid().then(|| (id.to_string(), info))
            })
            .collect();
        out.sort_by(|a, b| a.0.cmp(&b.0));
        out
    }

    /// Merges a remote binary Yrs update. Returns `true` when the update needs
    /// data this document does not have yet: yrs keeps the part that depends on
    /// it pending and integrates it when the missing update arrives.
    pub fn apply_update(&self, update_bytes: &[u8]) -> Result<bool, CollabError> {
        let update = Update::decode_v1(update_bytes)
            .map_err(|e| CollabError::InvalidUpdate(e.to_string()))?;
        let mut txn = self.doc.transact_mut();
        txn.apply_update(update)
            .map_err(|e| CollabError::InvalidUpdate(e.to_string()))?;
        Ok(txn.has_missing_updates())
    }

    /// Merges a remote binary Yrs update and returns the updated `NoteData`
    /// (preserving `base_state` for the local user's viewport pan/zoom).
    pub fn apply_remote_update(
        &self,
        update_bytes: &[u8],
        base_state: &State,
    ) -> Result<NoteData, CollabError> {
        self.apply_update(update_bytes)?;
        self.to_note(base_state)
    }

    /// Materializes the current CRDT state as a `NoteData`. Fails when the note
    /// has no metadata or no page left, and never invents IDs to make one. A
    /// page or layer whose shell cannot be read is left out, not an error.
    pub fn to_note(&self, base_state: &State) -> Result<NoteData, CollabError> {
        let txn = self.doc.transact();
        let meta_json = txn
            .get_map(ROOT_META)
            .and_then(|m| m.get(&txn, "json"))
            .map(|v| v.to_string(&txn))
            .ok_or_else(|| CollabError::InvalidState("the note has no metadata".into()))?;
        let meta: Meta = serde_json::from_str(&meta_json)
            .map_err(|e| CollabError::InvalidState(format!("the note metadata is unreadable: {e}")))?;
        if meta.id.is_empty() {
            return Err(CollabError::InvalidState("the note metadata has no id".into()));
        }

        let page_order = txn.get_array(ROOT_PAGE_ORDER);
        let pages_map = txn.get_map(ROOT_PAGES);
        let layers_map = txn.get_map(ROOT_LAYERS);

        let mut pages = Vec::new();
        if let (Some(po), Some(pm), Some(lm)) = (page_order, pages_map, layers_map) {
            let mut seen_pages = HashSet::new();
            for val in po.iter(&txn) {
                let page_id = val.to_string(&txn);
                if !seen_pages.insert(page_id.clone()) {
                    continue;
                }
                // A page another peer deleted concurrently is simply absent. So is a
                // page whose shell this version cannot read, or that has no readable
                // layer (as bad blocks are skipped): one bad shell must not stop the
                // note for every peer. The data stays in the CRDT.
                let Some(shell_raw) = pm.get(&txn, page_id.as_str()) else {
                    continue;
                };
                let Ok(mut page) = serde_json::from_str::<Page>(&shell_raw.to_string(&txn)) else {
                    continue;
                };
                page.layers.clear();
                if page.id.is_empty() {
                    continue;
                }

                let mut seen_layers = HashSet::new();
                for layer_id in layer_ids_of(&txn, &page_id) {
                    if !seen_layers.insert(layer_id.clone()) {
                        continue;
                    }
                    let Some(layer_raw) = lm.get(&txn, layer_id.as_str()) else {
                        continue;
                    };
                    let Ok(mut layer) = serde_json::from_str::<Layer>(&layer_raw.to_string(&txn))
                    else {
                        continue;
                    };
                    if layer.id.is_empty() {
                        continue;
                    }
                    layer.blocks = read_layer_blocks(&txn, &layer_id);
                    page.layers.push(layer);
                }
                if page.layers.is_empty() {
                    continue;
                }
                pages.push(page);
            }
        }

        // `normalize` below would invent a page for an empty list; refuse instead,
        // so every peer sees the same note or none.
        if pages.is_empty() {
            return Err(CollabError::InvalidState("the note has no pages".into()));
        }

        let mut note = NoteData {
            meta,
            content: Content { pages },
            state: base_state.clone(),
        };
        // Clamps the view state, and gives duplicate tape card ids the same
        // result on every peer, since the renaming depends only on the blocks.
        note.normalize();
        Ok(note)
    }

    pub fn encode_state_vector(&self) -> Vec<u8> {
        self.doc.transact().state_vector().encode_v1()
    }

    pub fn encode_diff(&self, remote_sv: &[u8]) -> Result<Vec<u8>, CollabError> {
        let sv = StateVector::decode_v1(remote_sv)
            .map_err(|e| CollabError::InvalidUpdate(e.to_string()))?;
        Ok(self.doc.transact().encode_diff_v1(&sv))
    }

    pub fn encode_full_state(&self) -> Vec<u8> {
        self.doc
            .transact()
            .encode_state_as_update_v1(&StateVector::default())
    }
}

impl Default for CollabDoc {
    fn default() -> Self {
        Self::new()
    }
}

/// What a write of the page structure is for.
#[derive(Clone, Copy, PartialEq, Eq)]
enum SeedMode {
    /// `replace_note`: each layer's blocks are made to match the note exactly.
    Replace,
    /// A structural change: existing layers keep their blocks (LayerDiffs own
    /// them). Only a layer created by the change takes its blocks from it.
    Structure,
}

/// The root types a structural write uses.
struct Roots {
    page_order: ArrayRef,
    pages: MapRef,
    layers: MapRef,
}

impl Roots {
    fn get_or_insert(txn: &mut TransactionMut<'_>) -> Self {
        Self {
            page_order: txn.get_or_insert_array(ROOT_PAGE_ORDER),
            pages: txn.get_or_insert_map(ROOT_PAGES),
            layers: txn.get_or_insert_map(ROOT_LAYERS),
        }
    }
}

/// Writes the page and layer structure from `pages` (the sender's whole list).
fn write_structure(
    txn: &mut TransactionMut<'_>,
    roots: &Roots,
    pages: &[Page],
    mode: SeedMode,
) -> Result<(), CollabError> {
    // A repeated page id would make the order ambiguous; the first one stays.
    let mut seen_pages: HashSet<&str> = HashSet::new();
    let pages: Vec<&Page> = pages
        .iter()
        .filter(|page| seen_pages.insert(page.id.as_str()))
        .collect();
    // Pages this version cannot read are not in the snapshot, but they stay with
    // their layers: a structural write must not delete data it cannot show (a
    // newer format, or damage). They keep their place after the snapshot's pages.
    let stale_in_map: Vec<String> = roots
        .pages
        .keys(txn)
        .filter(|id| !seen_pages.contains(id))
        .map(str::to_string)
        .collect();
    let order: Vec<String> = roots.page_order.iter(txn).map(|v| v.to_string(txn)).collect();
    let mut kept_pages: Vec<String> = Vec::new();
    for id in order.iter().chain(&stale_in_map) {
        if !seen_pages.contains(id.as_str())
            && !kept_pages.contains(id)
            && unreadable_shell::<Page>(txn, &roots.pages, id.as_str())
        {
            kept_pages.push(id.clone());
        }
    }
    let mut desired_order: Vec<&str> = pages.iter().map(|page| page.id.as_str()).collect();
    desired_order.extend(kept_pages.iter().map(String::as_str));
    sync_id_array(txn, &roots.page_order, &desired_order);

    // Pages the snapshot no longer has lose their shell and layer list, unless kept.
    for id in stale_in_map {
        if kept_pages.contains(&id) {
            continue;
        }
        roots.pages.remove(txn, id.as_str());
        let list = txn.get_or_insert_array(page_layers_key(&id).as_str());
        let len = list.len(txn);
        if len > 0 {
            list.remove_range(txn, 0, len);
        }
    }

    // The layers of a kept page are kept with it.
    let mut desired_layers: HashSet<String> = HashSet::new();
    for id in &kept_pages {
        desired_layers.extend(layer_ids_of(txn, id));
    }
    for page in &pages {
        let mut shell_page = (*page).clone();
        shell_page.layers.clear();
        put_json(txn, &roots.pages, &page.id, serde_json::to_string(&shell_page)?);

        let mut seen_layers: HashSet<&str> = HashSet::new();
        let layers: Vec<&Layer> = page
            .layers
            .iter()
            .filter(|layer| seen_layers.insert(layer.id.as_str()))
            .collect();
        // Layer shells this version cannot read stay in their page, as pages do.
        let mut layer_ids: Vec<String> = layers.iter().map(|layer| layer.id.clone()).collect();
        let list = txn.get_or_insert_array(page_layers_key(&page.id).as_str());
        let current: Vec<String> = list.iter(txn).map(|v| v.to_string(txn)).collect();
        for id in current {
            if !layer_ids.contains(&id) && unreadable_shell::<Layer>(txn, &roots.layers, id.as_str()) {
                layer_ids.push(id);
            }
        }
        let layer_refs: Vec<&str> = layer_ids.iter().map(String::as_str).collect();
        sync_id_array(txn, &list, &layer_refs);

        for layer in layers {
            desired_layers.insert(layer.id.clone());
            let existed = roots.layers.get(txn, layer.id.as_str()).is_some();
            let mut shell_layer = layer.clone();
            shell_layer.blocks.clear();
            put_json(txn, &roots.layers, &layer.id, serde_json::to_string(&shell_layer)?);

            if !existed || mode == SeedMode::Replace {
                write_layer_blocks(txn, layer, mode == SeedMode::Replace)?;
            }
        }
    }

    // Layers no page references any more, with their blocks and order. A layer
    // that comes back (undo) is new again and is seeded from the snapshot.
    let stale_layers: Vec<String> = roots
        .layers
        .keys(txn)
        .filter(|id| !desired_layers.contains(*id))
        .map(str::to_string)
        .collect();
    for id in stale_layers {
        if unreadable_shell::<Layer>(txn, &roots.layers, id.as_str()) {
            continue;
        }
        roots.layers.remove(txn, id.as_str());
        let lb_key = layer_blocks_key(&id);
        let blocks_map = txn.get_or_insert_map(lb_key.as_str());
        let keys: Vec<String> = blocks_map.keys(txn).map(str::to_string).collect();
        for key in keys {
            blocks_map.remove(txn, key.as_str());
        }
        let order = layer_order(txn, &id);
        let len = order.len(txn);
        if len > 0 {
            order.remove_range(txn, 0, len);
        }
    }
    Ok(())
}

/// Writes a layer's block set from a snapshot. With `drop_absent` (replace_note)
/// blocks the snapshot lacks are removed too.
fn write_layer_blocks(
    txn: &mut TransactionMut<'_>,
    layer: &Layer,
    drop_absent: bool,
) -> Result<(), CollabError> {
    let lb_key = layer_blocks_key(&layer.id);
    let blocks_map = txn.get_or_insert_map(lb_key.as_str());
    if drop_absent {
        let new_ids: HashSet<&str> = layer.blocks.iter().map(Block::id).collect();
        let stale: Vec<String> = blocks_map
            .keys(txn)
            .filter(|key| !new_ids.contains(key))
            .map(str::to_string)
            .collect();
        for key in stale {
            blocks_map.remove(txn, key.as_str());
        }
    }
    for block in &layer.blocks {
        let bid = block.id();
        // Blocks are immutable by ID: a key that exists already holds this block.
        if blocks_map.get(txn, bid).is_none() {
            blocks_map.insert(txn, bid, serde_json::to_string(block)?);
        }
    }
    let ids: Vec<&str> = layer.blocks.iter().map(Block::id).collect();
    let order = layer_order(txn, &layer.id);
    sync_id_array(txn, &order, &ids);
    Ok(())
}

/// Refuses an attachment entry a peer would not accept, before anything is written.
fn check_assets(assets: &[(String, AssetInfo)]) -> Result<(), CollabError> {
    for (id, info) in assets {
        if !is_valid_asset_id(id) || !info.is_valid() {
            return Err(CollabError::InvalidAsset(id.clone()));
        }
    }
    Ok(())
}

/// Writes each entry the `assets` map does not hold yet. An entry that is there
/// already is kept, so the first registration of an ID wins on every peer.
fn write_assets(txn: &mut TransactionMut<'_>, assets: &[(String, AssetInfo)]) -> Result<(), CollabError> {
    let map = txn.get_or_insert_map(ROOT_ASSETS);
    for (id, info) in assets {
        if map.get(txn, id.as_str()).is_none() {
            map.insert(txn, id.as_str(), serde_json::to_string(info)?);
        }
    }
    Ok(())
}

/// Whether `map` holds a shell under `key` that does not parse as `T`.
fn unreadable_shell<T: DeserializeOwned>(txn: &impl ReadTxn, map: &MapRef, key: &str) -> bool {
    map.get(txn, key)
        .is_some_and(|raw| serde_json::from_str::<T>(&raw.to_string(txn)).is_err())
}

/// The layer ids of a page, in order.
fn layer_ids_of(txn: &impl ReadTxn, page_id: &str) -> Vec<String> {
    txn.get_array(page_layers_key(page_id).as_str())
        .map(|list| list.iter(txn).map(|v| v.to_string(txn)).collect())
        .unwrap_or_default()
}

/// Writes `json` under `key` unless the map already holds exactly that text,
/// so an unchanged shell adds nothing to the update.
fn put_json(txn: &mut TransactionMut<'_>, map: &MapRef, key: &str, json: String) {
    if map.get(txn, key).map(|v| v.to_string(txn)).as_deref() != Some(json.as_str()) {
        map.insert(txn, key, json);
    }
}

/// The root array of a layer's block IDs in z-order. Created on first use.
fn layer_order(txn: &mut TransactionMut<'_>, layer_id: &str) -> ArrayRef {
    txn.get_or_insert_array(layer_order_key(layer_id).as_str())
}

/// The items of an array as strings, in order (a repeated item appears twice).
fn array_ids(txn: &impl ReadTxn, array: &ArrayRef) -> Vec<String> {
    array.iter(txn).map(|v| v.to_string(txn)).collect()
}

/// Makes `array` hold exactly `desired`, in order, and moves as little as it can.
/// Items `desired` does not name are removed, and so are repeats. Among the rest,
/// the longest run already in order stays and every other item is moved. Items
/// this write does not know about are left alone, so an item another peer
/// inserted concurrently survives.
fn sync_id_array(txn: &mut TransactionMut<'_>, array: &ArrayRef, desired: &[&str]) {
    let current = array_ids(txn, array);
    if current.iter().map(String::as_str).eq(desired.iter().copied()) {
        return;
    }
    // A repeated id in `desired` names one item: its first place is the one kept.
    let mut seen_desired: HashSet<&str> = HashSet::new();
    let desired: Vec<&str> = desired
        .iter()
        .copied()
        .filter(|id| seen_desired.insert(*id))
        .collect();
    let want: HashMap<&str, usize> = desired.iter().enumerate().map(|(i, id)| (*id, i)).collect();

    let mut remove_at: Vec<usize> = Vec::new();
    let mut kept: Vec<(usize, usize)> = Vec::new(); // (index in array, index in desired)
    let mut seen: HashSet<&str> = HashSet::new();
    for (index, id) in current.iter().enumerate() {
        match want.get(id.as_str()) {
            Some(&wanted) if seen.insert(id.as_str()) => kept.push((index, wanted)),
            _ => remove_at.push(index),
        }
    }
    let order: Vec<usize> = kept.iter().map(|&(_, wanted)| wanted).collect();
    let mut held: HashSet<&str> = HashSet::new();
    for (&(index, wanted), stays) in kept.iter().zip(lis_keep(&order)) {
        if stays {
            held.insert(desired[wanted]);
        } else {
            remove_at.push(index);
        }
    }
    remove_at.sort_unstable();
    for index in remove_at.into_iter().rev() {
        array.remove(txn, index as u32);
    }

    // What is left is the `held` items, in `desired` order. Missing ids go in as
    // runs, so a layer seeded from scratch takes one insert.
    let mut at: u32 = 0;
    let mut run: Vec<&str> = Vec::new();
    for id in desired {
        if held.contains(id) {
            if !run.is_empty() {
                array.insert_range(txn, at, run.iter().copied());
                at += run.len() as u32;
                run.clear();
            }
            at += 1;
        } else {
            run.push(id);
        }
    }
    if !run.is_empty() {
        array.insert_range(txn, at, run.iter().copied());
    }
}

/// Marks the positions of one longest strictly increasing subsequence of `seq`
/// (the values are distinct). Those items already sit in order; the rest move.
fn lis_keep(seq: &[usize]) -> Vec<bool> {
    // tails[k]: position in `seq` of the smallest tail of an increasing run of length k+1.
    let mut tails: Vec<usize> = Vec::new();
    let mut prev = vec![usize::MAX; seq.len()];
    for (i, &value) in seq.iter().enumerate() {
        let k = tails.partition_point(|&t| seq[t] < value);
        if k > 0 {
            prev[i] = tails[k - 1];
        }
        if k == tails.len() {
            tails.push(i);
        } else {
            tails[k] = i;
        }
    }
    let mut keep = vec![false; seq.len()];
    let mut cursor = tails.last().copied();
    while let Some(i) = cursor {
        keep[i] = true;
        cursor = (prev[i] != usize::MAX).then_some(prev[i]);
    }
    keep
}

/// Applies one layer's change. Block JSON goes to `lb:` and the z-order to
/// `bo:`. Removed IDs come out of the order in one scan. Each run of new blocks
/// goes in after the nearest earlier ID of `diff.order` that the array holds, so
/// a stroke is one insert. A reordered layer then has `reorder_known` applied.
fn apply_layer_diff_to_txn(txn: &mut TransactionMut<'_>, diff: &LayerDiff) -> Result<(), CollabError> {
    let lb_key = layer_blocks_key(&diff.layer_id);
    let blocks_map = txn.get_or_insert_map(lb_key.as_str());
    for removed_id in &diff.removed {
        blocks_map.remove(txn, removed_id.as_str());
    }
    for block in &diff.added {
        blocks_map.insert(txn, block.id(), serde_json::to_string(block)?);
    }

    let order = layer_order(txn, &diff.layer_id);
    let mut current = array_ids(txn, &order);

    // Removals: highest index first, so the lower indices stay valid.
    let removed: HashSet<&str> = diff.removed.iter().map(String::as_str).collect();
    let gone: Vec<usize> = current
        .iter()
        .enumerate()
        .filter(|(_, id)| removed.contains(id.as_str()))
        .map(|(index, _)| index)
        .collect();
    for &index in gone.iter().rev() {
        order.remove(txn, index as u32);
    }
    current.retain(|id| !removed.contains(id.as_str()));

    // Insertions. `slot` is where a run goes: just after its anchor (the nearest
    // earlier ID of `diff.order` the array holds), or at 0 when there is none.
    let mut present: HashMap<&str, usize> = HashMap::new();
    for (index, id) in current.iter().enumerate() {
        present.entry(id.as_str()).or_insert(index);
    }
    let new_ids: HashSet<&str> = diff
        .added
        .iter()
        .map(Block::id)
        .filter(|id| !present.contains_key(id))
        .collect();

    let mut groups: Vec<(usize, Vec<&str>)> = Vec::new();
    let mut placed: HashSet<&str> = HashSet::new();
    let mut slot = 0;
    let mut run: Vec<&str> = Vec::new();
    for id in &diff.order {
        if new_ids.contains(id.as_str()) {
            if placed.insert(id.as_str()) {
                run.push(id.as_str());
            }
        } else if let Some(&index) = present.get(id.as_str()) {
            if !run.is_empty() {
                groups.push((slot, std::mem::take(&mut run)));
            }
            slot = index + 1;
        }
    }
    if !run.is_empty() {
        groups.push((slot, run));
    }
    // New blocks that `diff.order` does not name go to the end.
    let tail: Vec<&str> = diff
        .added
        .iter()
        .map(Block::id)
        .filter(|id| new_ids.contains(*id) && placed.insert(*id))
        .collect();
    if !tail.is_empty() {
        groups.push((current.len(), tail));
    }
    // Highest slot first, so an insert never shifts a slot still to come. The sort
    // is stable: the tail, pushed last, lands after an anchored run at the same slot.
    groups.sort_by_key(|(slot, _)| *slot);
    for (slot, ids) in groups.iter().rev() {
        order.insert_range(txn, *slot as u32, ids.iter().copied());
    }

    if diff.reordered {
        reorder_known(txn, &order, &diff.order);
    }
    Ok(())
}

/// Puts the IDs `target` names into `target`'s order, as `applyOrdered` does on
/// the frontend. The longest run of them already in order stays. Every other
/// named ID moves to just after its predecessor in `target`. IDs `target` does
/// not name are never removed or moved, so a block another peer added at the
/// same time keeps its place.
fn reorder_known(txn: &mut TransactionMut<'_>, order: &ArrayRef, target: &[String]) {
    let mut live = array_ids(txn, order);
    let (named, stays) = in_order_plan(&live, target);
    for (rank, id) in named.iter().enumerate() {
        if stays[rank] {
            continue;
        }
        // Every copy comes out and one goes back in, so a repeated ID shows once.
        let copies: Vec<usize> = live
            .iter()
            .enumerate()
            .filter(|(_, item)| *item == id)
            .map(|(index, _)| index)
            .collect();
        for &index in copies.iter().rev() {
            order.remove(txn, index as u32);
            live.remove(index);
        }
        // The predecessor is another named ID, which is still in the array; if it
        // were missing the block would go to the front rather than be lost.
        let at = if rank == 0 {
            0
        } else {
            live.iter()
                .position(|item| *item == named[rank - 1])
                .map_or(0, |p| p + 1)
        };
        order.insert(txn, at as u32, id.as_str());
        live.insert(at, id.clone());
    }
}

/// The IDs of `target` that the array `live` holds, once each and in `target`'s
/// order, and which of them already sit in that order: the longest run of them
/// in array order stays (`true`).
fn in_order_plan(live: &[String], target: &[String]) -> (Vec<String>, Vec<bool>) {
    let held: HashSet<&str> = live.iter().map(String::as_str).collect();
    let mut rank: HashMap<&str, usize> = HashMap::new();
    let mut named: Vec<String> = Vec::new();
    for id in target {
        if held.contains(id.as_str()) && !rank.contains_key(id.as_str()) {
            rank.insert(id.as_str(), named.len());
            named.push(id.clone());
        }
    }
    // The ranks in array order, first copy of each ID only.
    let mut seen: HashSet<&str> = HashSet::new();
    let ranks: Vec<usize> = live
        .iter()
        .filter_map(|id| {
            rank.get(id.as_str())
                .copied()
                .filter(|_| seen.insert(id.as_str()))
        })
        .collect();
    let mut stays = vec![false; named.len()];
    for (&r, stay) in ranks.iter().zip(lis_keep(&ranks)) {
        stays[r] = stay;
    }
    (named, stays)
}

/// A layer's blocks in z-order. A repeated ID shows once, where it first sits
/// (two peers may insert one block at once). Blocks the order does not name
/// follow, sorted by ID, so every peer shows the same layer.
fn read_layer_blocks(txn: &yrs::Transaction<'_>, layer_id: &str) -> Vec<Block> {
    let lb_key = layer_blocks_key(layer_id);
    let Some(blocks_map) = txn.get_map(lb_key.as_str()) else {
        return Vec::new();
    };
    let order = txn
        .get_array(layer_order_key(layer_id).as_str())
        .map(|array| array_ids(txn, &array))
        .unwrap_or_default();

    let mut all_blocks: HashMap<String, Block> = HashMap::new();
    for (k, v) in blocks_map.iter(txn) {
        if let Ok(block) = serde_json::from_str::<Block>(&v.to_string(txn)) {
            all_blocks.insert(k.to_string(), block);
        }
    }

    // `remove` makes a repeated ID show once: its second place finds nothing left.
    let mut out = Vec::with_capacity(all_blocks.len());
    for id in order {
        if let Some(block) = all_blocks.remove(&id) {
            out.push(block);
        }
    }
    // Any concurrently added remote blocks not yet in `order` are appended in
    // deterministic ID order so every peer converges to the exact same layer.
    if !all_blocks.is_empty() {
        let mut rest: Vec<(String, Block)> = all_blocks.into_iter().collect();
        rest.sort_by(|a, b| a.0.cmp(&b.0));
        out.extend(rest.into_iter().map(|(_, b)| b));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use common::structs::data::{BlockLink, MathBlock, Point, Stroke, TapeBlock, TextBlock, TextRun};

    fn text_block(id: &str, text: &str) -> Block {
        Block::Text(TextBlock {
            id: id.into(),
            x: 10.0,
            y: 20.0,
            width: 100.0,
            text: text.into(),
            font_size: 16.0,
            color: "#000000".into(),
            rotation: None,
            font_family: None,
            align: None,
            runs: None,
            link: None,
        })
    }

    fn added(layer_id: &str, block: Block, order: Vec<String>) -> LayerDiff {
        LayerDiff {
            layer_id: layer_id.into(),
            removed: vec![],
            added: vec![block],
            order,
            reordered: false,
        }
    }

    fn removal(layer_id: &str, id: &str, order: Vec<String>) -> LayerDiff {
        LayerDiff {
            layer_id: layer_id.into(),
            removed: vec![id.into()],
            added: vec![],
            order,
            reordered: false,
        }
    }

    fn change(page_id: &str, diff: LayerDiff) -> CollabChange {
        CollabChange {
            page_id: page_id.into(),
            layers: vec![diff],
            pages: None,
        }
    }

    /// Block IDs of one layer of one page, in z-order.
    fn block_ids(note: &NoteData, page: usize, layer: usize) -> Vec<String> {
        note.content.pages[page].layers[layer]
            .blocks
            .iter()
            .map(|b| b.id().to_string())
            .collect()
    }

    fn ids(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    /// The same IDs sorted, for a test where the order of concurrent blocks is not under test.
    fn sorted(mut list: Vec<String>) -> Vec<String> {
        list.sort();
        list
    }

    /// The block order of one layer as the CRDT holds it (`bo:`), repeats included.
    fn raw_order(doc: &CollabDoc, layer_id: &str) -> Vec<String> {
        let txn = doc.doc.transact();
        txn.get_array(layer_order_key(layer_id).as_str())
            .map(|array| array_ids(&txn, &array))
            .unwrap_or_default()
    }

    fn asset_info(origin: &str) -> AssetInfo {
        AssetInfo {
            mime: "image/png".into(),
            size: 3,
            hash: "ab".repeat(32),
            origin: origin.into(),
        }
    }

    /// One block of each v11 kind that carries a new field: a linked stroke, a
    /// tape, a formula, and a linked text box with a formula run.
    fn v11_blocks() -> Vec<Block> {
        let link = |page: &str| BlockLink {
            id: "g".into(),
            note: None,
            page: Some(page.into()),
            label: "Elsewhere".into(),
        };
        let stroke = Block::Stroke(Stroke {
            id: "s".into(),
            points: vec![Point { x: 1.0, y: 2.0, pressure: 0.5 }],
            color: "#000000".into(),
            thickness: 2.0,
            opacity: 1.0,
            smoothed: None,
            thinning: None,
            fill: None,
            fill_opacity: None,
            link: Some(link("p2")),
        });
        let tape = Block::Tape(TapeBlock {
            id: "k".into(),
            card_id: "c".into(),
            x: 0.0,
            y: 0.0,
            width: 40.0,
            height: 80.0,
            rotation: Some(0.5),
            color: "#ffcc00".into(),
        });
        let math = Block::Math(MathBlock {
            id: "m".into(),
            x: 3.0,
            y: 4.0,
            width: 60.0,
            height: 20.0,
            latex: r"\frac{a}{b}".into(),
            font_size: 20.0,
            color: "#000000".into(),
            rotation: None,
            inline: None,
        });
        let run = |text: &str, math: bool| TextRun {
            text: text.into(),
            bold: false,
            italic: false,
            underline: false,
            strikethrough: false,
            color: None,
            font_size: None,
            font_family: None,
            math,
        };
        let text = Block::Text(TextBlock {
            id: "t".into(),
            x: 10.0,
            y: 20.0,
            width: 100.0,
            text: "a/b".into(),
            font_size: 16.0,
            color: "#000000".into(),
            rotation: None,
            font_family: None,
            align: None,
            runs: Some(vec![run("a/b", true)]),
            link: Some(link("p3")),
        });
        vec![stroke, tape, math, text]
    }

    /// The v11 block kinds survive the document, on the peer that wrote them
    /// and on one that took them from an update.
    #[test]
    fn v11_block_kinds_round_trip_through_the_document() {
        let mut initial = NoteData::default();
        initial.content.pages[0].layers[1].blocks = v11_blocks();
        let want = serde_json::to_value(&initial.content.pages[0].layers[1].blocks).unwrap();

        let doc = CollabDoc::from_note(&initial).unwrap();
        let own = doc.to_note(&State::default()).unwrap();
        assert_eq!(serde_json::to_value(&own.content.pages[0].layers[1].blocks).unwrap(), want);

        let peer = CollabDoc::new();
        let synced = peer
            .apply_remote_update(&doc.encode_full_state(), &State::default())
            .unwrap();
        assert_eq!(serde_json::to_value(&synced.content.pages[0].layers[1].blocks).unwrap(), want);
    }

    #[test]
    fn merges_concurrent_edits_from_two_peers() {
        let mut initial = NoteData::default();
        initial.meta.title = "Classroom".into();
        let page_id = initial.content.pages[0].id.clone();
        let layer_id = initial.content.pages[0].layers[1].id.clone();

        let peer_a = CollabDoc::from_note(&initial).unwrap();
        let peer_b = CollabDoc::new();
        peer_b
            .apply_remote_update(&peer_a.encode_full_state(), &State::default())
            .unwrap();

        // Peer A adds block "b-a", Peer B concurrently adds "b-b".
        let upd_a = peer_a
            .apply_local_change(&CollabChange {
                page_id: page_id.clone(),
                layers: vec![added(&layer_id, text_block("b-a", "From A"), vec!["b-a".into()])],
                pages: None,
            })
            .unwrap();
        let upd_b = peer_b
            .apply_local_change(&CollabChange {
                page_id: page_id.clone(),
                layers: vec![added(&layer_id, text_block("b-b", "From B"), vec!["b-b".into()])],
                pages: None,
            })
            .unwrap();

        let note_a = peer_a.apply_remote_update(&upd_b, &State::default()).unwrap();
        let note_b = peer_b.apply_remote_update(&upd_a, &State::default()).unwrap();

        assert_eq!(block_ids(&note_a, 0, 1), block_ids(&note_b, 0, 1));
        assert_eq!(sorted(block_ids(&note_a, 0, 1)), ids(&["b-a", "b-b"]));
    }

    #[test]
    fn state_vector_catch_up_syncs_late_joiner() {
        let mut initial = NoteData::default();
        initial.meta.title = "Physics".into();
        let page_id = initial.content.pages[0].id.clone();
        let layer_id = initial.content.pages[0].layers[1].id.clone();

        let host = CollabDoc::from_note(&initial).unwrap();
        let joiner = CollabDoc::new();
        joiner
            .apply_remote_update(&host.encode_full_state(), &State::default())
            .unwrap();

        let sv_before = joiner.encode_state_vector();
        host.apply_local_change(&CollabChange {
            page_id,
            layers: vec![added(&layer_id, text_block("t1", "Newton's law"), vec!["t1".into()])],
            pages: None,
        })
        .unwrap();

        let catchup = host.encode_diff(&sv_before).unwrap();
        let synced = joiner.apply_remote_update(&catchup, &State::default()).unwrap();
        assert_eq!(synced.meta.title, "Physics");
        assert_eq!(synced.content.pages[0].layers[1].blocks.len(), 1);
    }

    #[test]
    fn rejects_corrupt_remote_update() {
        let doc = CollabDoc::new();
        assert!(matches!(
            doc.apply_remote_update(b"\xff\xff\xff", &State::default()),
            Err(CollabError::InvalidUpdate(_))
        ));
    }

    #[test]
    fn structural_change_does_not_resurrect_removed_blocks_or_clobber_concurrent_pages() {
        let mut initial = NoteData::default();
        let page0 = initial.content.pages[0].clone();
        let layer_id = page0.layers[1].id.clone();
        initial.content.pages[0].layers[1].blocks.push(text_block("b1", "Keep"));
        initial.content.pages[0].layers[1].blocks.push(text_block("b2", "Delete me"));

        let peer_a = CollabDoc::from_note(&initial).unwrap();
        let peer_b = CollabDoc::new();
        peer_b
            .apply_remote_update(&peer_a.encode_full_state(), &State::default())
            .unwrap();

        // Peer A deletes "b2" with a LayerDiff and renames page 0 with a snapshot.
        // The snapshot still lists "b2": a structural change does not remove blocks.
        let mut pages_a = initial.content.pages.clone();
        pages_a[0].name = "Intro".into();
        let upd_a = peer_a
            .apply_local_change(&CollabChange {
                page_id: page0.id.clone(),
                layers: vec![LayerDiff {
                    layer_id: layer_id.clone(),
                    removed: vec!["b2".into()],
                    added: vec![],
                    order: vec!["b1".into()],
                    reordered: false,
                }],
                pages: Some(pages_a),
            })
            .unwrap();

        // Peer B concurrently adds a second page.
        let mut pages_b = initial.content.pages.clone();
        pages_b.push(Page {
            id: "page-2".into(),
            ..Default::default()
        });
        let upd_b = peer_b
            .apply_local_change(&CollabChange {
                page_id: "page-2".into(),
                layers: vec![],
                pages: Some(pages_b),
            })
            .unwrap();

        let note_a = peer_a.apply_remote_update(&upd_b, &State::default()).unwrap();
        let note_b = peer_b.apply_remote_update(&upd_a, &State::default()).unwrap();

        for note in [&note_a, &note_b] {
            assert_eq!(note.content.pages.len(), 2);
            assert_eq!(note.content.pages[0].name, "Intro");
            assert_eq!(block_ids(note, 0, 1), ids(&["b1"]));
        }
    }

    #[test]
    fn remote_stroke_survives_structural_edit_whose_snapshot_predates_it() {
        let mut initial = NoteData::default();
        let page0 = initial.content.pages[0].clone();
        let layer_id = page0.layers[1].id.clone();
        initial.content.pages[0].layers[1].blocks.push(text_block("b1", "Old"));

        let peer_a = CollabDoc::from_note(&initial).unwrap();
        let peer_b = CollabDoc::new();
        peer_b
            .apply_remote_update(&peer_a.encode_full_state(), &State::default())
            .unwrap();

        // Peer B draws "s1". Peer A receives it, so its CRDT holds the stroke...
        let upd_b = peer_b
            .apply_local_change(&CollabChange {
                page_id: page0.id.clone(),
                layers: vec![added(&layer_id, text_block("s1", "Remote"), vec!["b1".into(), "s1".into()])],
                pages: None,
            })
            .unwrap();
        peer_a
            .apply_remote_update(&upd_b, &State::default())
            .unwrap();

        // ...but A's structural edit (say, undoing a page rename) carries a
        // snapshot from before the stroke. The stroke must survive on both peers.
        let mut stale = initial.content.pages.clone();
        stale[0].name = "Intro".into();
        let upd_a = peer_a
            .apply_local_change(&CollabChange {
                page_id: page0.id.clone(),
                layers: vec![],
                pages: Some(stale),
            })
            .unwrap();

        let note_a = peer_a.to_note(&State::default()).unwrap();
        let note_b = peer_b.apply_remote_update(&upd_a, &State::default()).unwrap();
        assert_eq!(block_ids(&note_a, 0, 1), ids(&["b1", "s1"]));
        assert_eq!(block_ids(&note_b, 0, 1), ids(&["b1", "s1"]));
        assert_eq!(note_b.content.pages[0].name, "Intro");
    }

    #[test]
    fn stroke_drawn_concurrently_with_structural_edit_survives() {
        let mut initial = NoteData::default();
        let page0 = initial.content.pages[0].clone();
        let layer_id = page0.layers[1].id.clone();
        initial.content.pages[0].layers[1].blocks.push(text_block("b1", "Old"));

        let peer_a = CollabDoc::from_note(&initial).unwrap();
        let peer_b = CollabDoc::new();
        peer_b
            .apply_remote_update(&peer_a.encode_full_state(), &State::default())
            .unwrap();

        // Neither peer has seen the other's change when they make it.
        let upd_b = peer_b
            .apply_local_change(&CollabChange {
                page_id: page0.id.clone(),
                layers: vec![added(&layer_id, text_block("s1", "Remote"), vec!["b1".into(), "s1".into()])],
                pages: None,
            })
            .unwrap();
        let mut renamed = initial.content.pages.clone();
        renamed[0].name = "Intro".into();
        let upd_a = peer_a
            .apply_local_change(&CollabChange {
                page_id: page0.id.clone(),
                layers: vec![],
                pages: Some(renamed),
            })
            .unwrap();

        let note_a = peer_a.apply_remote_update(&upd_b, &State::default()).unwrap();
        let note_b = peer_b.apply_remote_update(&upd_a, &State::default()).unwrap();
        for note in [&note_a, &note_b] {
            assert_eq!(block_ids(note, 0, 1), ids(&["b1", "s1"]));
            assert_eq!(note.content.pages[0].name, "Intro");
        }
    }

    #[test]
    fn new_page_takes_its_blocks_from_the_snapshot() {
        let initial = NoteData::default();
        let peer_a = CollabDoc::from_note(&initial).unwrap();
        let peer_b = CollabDoc::new();
        peer_b
            .apply_remote_update(&peer_a.encode_full_state(), &State::default())
            .unwrap();

        // A page added with a stroke already on it (paste, duplicate).
        let mut page2 = Page {
            id: "page-2".into(),
            ..Default::default()
        };
        page2.layers[1].blocks.push(text_block("n1", "Pasted"));
        let mut pages = initial.content.pages.clone();
        pages.push(page2);
        let upd_a = peer_a
            .apply_local_change(&CollabChange {
                page_id: "page-2".into(),
                layers: vec![],
                pages: Some(pages),
            })
            .unwrap();

        let note_b = peer_b.apply_remote_update(&upd_a, &State::default()).unwrap();
        assert_eq!(note_b.content.pages.len(), 2);
        assert_eq!(block_ids(&note_b, 1, 1), ids(&["n1"]));
    }

    #[test]
    fn deleted_layer_is_cleaned_up_and_its_blocks_return_on_undo() {
        let mut initial = NoteData::default();
        initial.content.pages[0].layers[1].blocks.push(text_block("b1", "Keep"));
        let page0 = initial.content.pages[0].clone();
        let drawing_layer = page0.layers[1].clone();

        let peer_a = CollabDoc::from_note(&initial).unwrap();
        let peer_b = CollabDoc::new();
        peer_b
            .apply_remote_update(&peer_a.encode_full_state(), &State::default())
            .unwrap();

        // Delete the drawing layer.
        let mut without = initial.content.pages.clone();
        without[0].layers.retain(|l| l.id != drawing_layer.id);
        let upd_delete = peer_a
            .apply_local_change(&CollabChange {
                page_id: page0.id.clone(),
                layers: vec![],
                pages: Some(without),
            })
            .unwrap();
        let note_b = peer_b.apply_remote_update(&upd_delete, &State::default()).unwrap();
        assert_eq!(note_b.content.pages[0].layers.len(), 1);
        assert!(raw_order(&peer_b, &drawing_layer.id).is_empty(), "the deleted layer's order is cleared");

        // Undo restores the layer with its blocks, which come from the snapshot.
        let upd_undo = peer_a
            .apply_local_change(&CollabChange {
                page_id: page0.id.clone(),
                layers: vec![],
                pages: Some(initial.content.pages.clone()),
            })
            .unwrap();
        let note_b = peer_b.apply_remote_update(&upd_undo, &State::default()).unwrap();
        assert_eq!(note_b.content.pages[0].layers.len(), 2);
        assert_eq!(block_ids(&note_b, 0, 1), ids(&["b1"]));
        assert_eq!(raw_order(&peer_b, &drawing_layer.id), ids(&["b1"]));
    }

    #[test]
    fn layers_added_to_one_page_concurrently_both_survive() {
        let initial = NoteData::default();
        let page0 = initial.content.pages[0].clone();
        let peer_a = CollabDoc::from_note(&initial).unwrap();
        let peer_b = CollabDoc::new();
        peer_b
            .apply_remote_update(&peer_a.encode_full_state(), &State::default())
            .unwrap();

        let mut with_a = initial.content.pages.clone();
        let layer_a = Layer::default();
        let id_a = layer_a.id.clone();
        with_a[0].layers.push(layer_a);
        let upd_a = peer_a
            .apply_local_change(&CollabChange {
                page_id: page0.id.clone(),
                layers: vec![],
                pages: Some(with_a),
            })
            .unwrap();

        let mut with_b = initial.content.pages.clone();
        let layer_b = Layer::default();
        let id_b = layer_b.id.clone();
        with_b[0].layers.push(layer_b);
        let upd_b = peer_b
            .apply_local_change(&CollabChange {
                page_id: page0.id.clone(),
                layers: vec![],
                pages: Some(with_b),
            })
            .unwrap();

        let note_a = peer_a.apply_remote_update(&upd_b, &State::default()).unwrap();
        let note_b = peer_b.apply_remote_update(&upd_a, &State::default()).unwrap();
        let layer_ids = |note: &NoteData| -> HashSet<String> {
            note.content.pages[0].layers.iter().map(|l| l.id.clone()).collect()
        };
        assert_eq!(layer_ids(&note_a), layer_ids(&note_b));
        assert!(layer_ids(&note_a).contains(&id_a));
        assert!(layer_ids(&note_a).contains(&id_b));
    }

    #[test]
    fn moving_one_page_keeps_a_concurrent_delete_of_another_page() {
        let mut initial = NoteData::default();
        let pages: Vec<Page> = ["p0", "p1", "p2"]
            .iter()
            .map(|id| Page {
                id: (*id).into(),
                ..Default::default()
            })
            .collect();
        initial.content.pages = pages.clone();
        let peer_a = CollabDoc::from_note(&initial).unwrap();
        let peer_b = CollabDoc::new();
        peer_b
            .apply_remote_update(&peer_a.encode_full_state(), &State::default())
            .unwrap();

        // A moves p0 to the end. Only p0 is out of place, so only p0 moves.
        let moved = vec![pages[1].clone(), pages[2].clone(), pages[0].clone()];
        let upd_a = peer_a
            .apply_local_change(&CollabChange {
                page_id: "p0".into(),
                layers: vec![],
                pages: Some(moved),
            })
            .unwrap();
        // B deletes p1 at the same time.
        let upd_b = peer_b
            .apply_local_change(&CollabChange {
                page_id: "p0".into(),
                layers: vec![],
                pages: Some(vec![pages[0].clone(), pages[2].clone()]),
            })
            .unwrap();

        let note_a = peer_a.apply_remote_update(&upd_b, &State::default()).unwrap();
        let note_b = peer_b.apply_remote_update(&upd_a, &State::default()).unwrap();
        let order = |note: &NoteData| -> Vec<String> {
            note.content.pages.iter().map(|p| p.id.clone()).collect()
        };
        assert_eq!(order(&note_a), vec!["p2", "p0"]);
        assert_eq!(order(&note_b), vec!["p2", "p0"]);
    }

    #[test]
    fn to_note_refuses_an_empty_or_layerless_crdt_instead_of_inventing_ids() {
        assert!(matches!(
            CollabDoc::new().to_note(&State::default()),
            Err(CollabError::InvalidState(_))
        ));

        let initial = NoteData::default();
        let doc = CollabDoc::from_note(&initial).unwrap();
        let mut pages = initial.content.pages.clone();
        pages[0].layers.clear();
        doc.apply_local_change(&CollabChange {
            page_id: pages[0].id.clone(),
            layers: vec![],
            pages: Some(pages),
        })
        .unwrap();
        assert!(matches!(
            doc.to_note(&State::default()),
            Err(CollabError::InvalidState(_))
        ));
    }

    /// The raw JSON stored under `key` in the root map `root`, if any.
    fn raw_entry(doc: &CollabDoc, root: &str, key: &str) -> Option<String> {
        let txn = doc.doc.transact();
        txn.get_map(root)
            .and_then(|map| map.get(&txn, key))
            .map(|v| v.to_string(&txn))
    }

    #[test]
    fn a_corrupt_shell_is_left_out_of_the_note_and_kept_by_a_structural_write() {
        let mut initial = NoteData::default();
        initial.content.pages = ["p0", "p1", "p2"]
            .iter()
            .map(|id| Page {
                id: (*id).into(),
                ..Default::default()
            })
            .collect();
        let doc = CollabDoc::from_note(&initial).unwrap();
        let p0_layers: Vec<String> = initial.content.pages[0]
            .layers
            .iter()
            .map(|l| l.id.clone())
            .collect();

        // Damage p1's page shell and p0's second layer shell, as a newer format or
        // a bad write would leave them.
        {
            let mut txn = doc.doc.transact_mut();
            txn.get_or_insert_map(ROOT_PAGES)
                .insert(&mut txn, "p1", "{not json".to_string());
            txn.get_or_insert_map(ROOT_LAYERS)
                .insert(&mut txn, p0_layers[1].as_str(), "{not json".to_string());
        }

        // The note still loads: p1 is left out and p0 shows without its bad layer.
        let note = doc.to_note(&State::default()).unwrap();
        let page_ids: Vec<&str> = note.content.pages.iter().map(|p| p.id.as_str()).collect();
        assert_eq!(page_ids, vec!["p0", "p2"]);
        let shown: Vec<String> = note.content.pages[0].layers.iter().map(|l| l.id.clone()).collect();
        assert_eq!(shown, vec![p0_layers[0].clone()]);

        // A structural write from a snapshot that knows neither damaged shell
        // deletes p2 (readable, not in the snapshot) and keeps p1 and the bad layer.
        let snapshot = vec![Page {
            layers: vec![initial.content.pages[0].layers[0].clone()],
            ..initial.content.pages[0].clone()
        }];
        doc.apply_local_change(&CollabChange {
            page_id: "p0".into(),
            layers: vec![],
            pages: Some(snapshot),
        })
        .unwrap();

        assert_eq!(raw_entry(&doc, ROOT_PAGES, "p1").as_deref(), Some("{not json"));
        assert_eq!(raw_entry(&doc, ROOT_PAGES, "p2"), None, "a readable page not in the snapshot is deleted");
        assert_eq!(raw_entry(&doc, ROOT_LAYERS, p0_layers[1].as_str()).as_deref(), Some("{not json"));
        let txn = doc.doc.transact();
        let order: Vec<String> = txn
            .get_array(ROOT_PAGE_ORDER)
            .unwrap()
            .iter(&txn)
            .map(|v| v.to_string(&txn))
            .collect();
        assert_eq!(order, vec!["p0", "p1"], "the kept page keeps its place after the snapshot's pages");
        drop(txn);
        let note = doc.to_note(&State::default()).unwrap();
        assert_eq!(note.content.pages.len(), 1);
    }

    #[test]
    fn replace_note_makes_blocks_match_the_note_exactly() {
        let mut initial = NoteData::default();
        initial.content.pages[0].layers[1].blocks.push(text_block("b1", "Old"));
        initial.content.pages[0].layers[1].blocks.push(text_block("b2", "Gone"));
        let doc = CollabDoc::from_note(&initial).unwrap();

        let mut replacement = initial.clone();
        replacement.content.pages[0].layers[1].blocks = vec![text_block("b1", "Old"), text_block("b3", "New")];
        doc.replace_note(&replacement).unwrap();

        let note = doc.to_note(&State::default()).unwrap();
        assert_eq!(block_ids(&note, 0, 1), ids(&["b1", "b3"]));
    }

    #[test]
    fn lis_keeps_the_longest_run_already_in_order() {
        assert_eq!(lis_keep(&[0, 1, 2]), vec![true, true, true]);
        assert_eq!(lis_keep(&[2, 0, 1]), vec![false, true, true]);
        assert_eq!(lis_keep(&[2, 1, 0]), vec![false, false, true]);
        assert_eq!(lis_keep(&[]), Vec::<bool>::new());
    }

    #[test]
    fn appending_or_removing_one_block_on_a_large_layer_sends_a_small_update() {
        let mut initial = NoteData::default();
        let page0 = initial.content.pages[0].clone();
        let layer_id = page0.layers[1].id.clone();
        initial.content.pages[0].layers[1].blocks =
            (0..10_000).map(|i| text_block(&format!("b{i}"), "x")).collect();
        let doc = CollabDoc::from_note(&initial).unwrap();
        let mut order = block_ids(&initial, 0, 1);

        // A new stroke. The diff names every block of the layer, as the frontend sends it.
        order.push("s1".into());
        let append = doc
            .apply_local_change(&change(&page0.id, added(&layer_id, text_block("s1", "New"), order.clone())))
            .unwrap();
        assert!(append.len() < 4096, "an append sent {} bytes", append.len());

        let gone = order.remove(5_000);
        let erase = doc
            .apply_local_change(&change(&page0.id, removal(&layer_id, &gone, order.clone())))
            .unwrap();
        assert!(erase.len() < 4096, "a removal sent {} bytes", erase.len());

        let note = doc.to_note(&State::default()).unwrap();
        assert_eq!(block_ids(&note, 0, 1), order);
    }

    #[test]
    fn concurrent_appends_leave_both_peers_in_the_same_order() {
        let mut initial = NoteData::default();
        let page0 = initial.content.pages[0].clone();
        let layer_id = page0.layers[1].id.clone();
        initial.content.pages[0].layers[1].blocks.push(text_block("b1", "Base"));

        let peer_a = CollabDoc::from_note(&initial).unwrap();
        let peer_b = CollabDoc::new();
        peer_b.apply_update(&peer_a.encode_full_state()).unwrap();

        // Both peers append to the same layer without seeing the other's stroke.
        let upd_a = peer_a
            .apply_local_change(&change(&page0.id, added(&layer_id, text_block("a1", "A"), ids(&["b1", "a1"]))))
            .unwrap();
        let upd_b = peer_b
            .apply_local_change(&change(&page0.id, added(&layer_id, text_block("c1", "C"), ids(&["b1", "c1"]))))
            .unwrap();

        let note_a = peer_a.apply_remote_update(&upd_b, &State::default()).unwrap();
        let note_b = peer_b.apply_remote_update(&upd_a, &State::default()).unwrap();
        assert_eq!(block_ids(&note_a, 0, 1), block_ids(&note_b, 0, 1));
        assert_eq!(block_ids(&note_a, 0, 1)[0], "b1");
        assert_eq!(sorted(block_ids(&note_a, 0, 1)), ids(&["a1", "b1", "c1"]));
    }

    #[test]
    fn reorder_keeps_a_block_the_sender_did_not_know_in_place() {
        let mut initial = NoteData::default();
        let page0 = initial.content.pages[0].clone();
        let layer_id = page0.layers[1].id.clone();
        initial.content.pages[0].layers[1].blocks =
            vec![text_block("b1", "One"), text_block("b2", "Two"), text_block("b3", "Three")];

        let peer_a = CollabDoc::from_note(&initial).unwrap();
        let peer_b = CollabDoc::new();
        peer_b.apply_update(&peer_a.encode_full_state()).unwrap();

        // B inserts "s1" between b1 and b2. A, which has not seen it, moves b3 to the front.
        let upd_b = peer_b
            .apply_local_change(&change(&page0.id, added(&layer_id, text_block("s1", "Mid"), ids(&["b1", "s1", "b2", "b3"]))))
            .unwrap();
        let reorder = LayerDiff {
            layer_id: layer_id.clone(),
            removed: vec![],
            added: vec![],
            order: ids(&["b3", "b1", "b2"]),
            reordered: true,
        };
        let upd_a = peer_a.apply_local_change(&change(&page0.id, reorder)).unwrap();

        let note_a = peer_a.apply_remote_update(&upd_b, &State::default()).unwrap();
        let note_b = peer_b.apply_remote_update(&upd_a, &State::default()).unwrap();
        assert_eq!(block_ids(&note_a, 0, 1), ids(&["b3", "b1", "s1", "b2"]));
        assert_eq!(block_ids(&note_b, 0, 1), ids(&["b3", "b1", "s1", "b2"]));
    }

    #[test]
    fn a_middle_insert_lands_after_its_predecessor() {
        let mut initial = NoteData::default();
        let page0 = initial.content.pages[0].clone();
        let layer_id = page0.layers[1].id.clone();
        initial.content.pages[0].layers[1].blocks =
            vec![text_block("b1", "One"), text_block("b2", "Two"), text_block("b3", "Three")];

        let peer_a = CollabDoc::from_note(&initial).unwrap();
        let peer_b = CollabDoc::new();
        peer_b.apply_update(&peer_a.encode_full_state()).unwrap();

        let upd_a = peer_a
            .apply_local_change(&change(&page0.id, added(&layer_id, text_block("m", "Mid"), ids(&["b1", "m", "b2", "b3"]))))
            .unwrap();

        let note_a = peer_a.to_note(&State::default()).unwrap();
        let note_b = peer_b.apply_remote_update(&upd_a, &State::default()).unwrap();
        assert_eq!(block_ids(&note_a, 0, 1), ids(&["b1", "m", "b2", "b3"]));
        assert_eq!(block_ids(&note_b, 0, 1), ids(&["b1", "m", "b2", "b3"]));
    }

    #[test]
    fn a_new_block_the_order_does_not_name_goes_to_the_end() {
        let mut initial = NoteData::default();
        let page0 = initial.content.pages[0].clone();
        let layer_id = page0.layers[1].id.clone();
        initial.content.pages[0].layers[1].blocks = vec![text_block("b1", "One"), text_block("b2", "Two")];

        let doc = CollabDoc::from_note(&initial).unwrap();
        let unnamed = LayerDiff {
            layer_id: layer_id.clone(),
            removed: vec![],
            added: vec![text_block("x", "Not named")],
            order: ids(&["b1", "b2"]),
            reordered: false,
        };
        doc.apply_local_change(&change(&page0.id, unnamed)).unwrap();

        let note = doc.to_note(&State::default()).unwrap();
        assert_eq!(block_ids(&note, 0, 1), ids(&["b1", "b2", "x"]));
    }

    #[test]
    fn concurrent_delete_and_undo_leave_one_copy_of_the_block() {
        let mut initial = NoteData::default();
        let page0 = initial.content.pages[0].clone();
        let layer_id = page0.layers[1].id.clone();
        initial.content.pages[0].layers[1].blocks =
            vec![text_block("b1", "One"), text_block("b2", "Two"), text_block("b3", "Three")];

        let peer_a = CollabDoc::from_note(&initial).unwrap();
        let peer_b = CollabDoc::new();
        peer_b.apply_update(&peer_a.encode_full_state()).unwrap();

        // A deletes b2 while B deletes it and then undoes the delete, which puts it back.
        let upd_a = peer_a
            .apply_local_change(&change(&page0.id, removal(&layer_id, "b2", ids(&["b1", "b3"]))))
            .unwrap();
        let del_b = peer_b
            .apply_local_change(&change(&page0.id, removal(&layer_id, "b2", ids(&["b1", "b3"]))))
            .unwrap();
        let undo_b = peer_b
            .apply_local_change(&change(&page0.id, added(&layer_id, text_block("b2", "Two"), ids(&["b1", "b2", "b3"]))))
            .unwrap();

        peer_a.apply_update(&del_b).unwrap();
        peer_a.apply_update(&undo_b).unwrap();
        peer_b.apply_update(&upd_a).unwrap();
        for doc in [&peer_a, &peer_b] {
            let note = doc.to_note(&State::default()).unwrap();
            assert_eq!(block_ids(&note, 0, 1), ids(&["b1", "b2", "b3"]));
            assert_eq!(raw_order(doc, &layer_id), ids(&["b1", "b2", "b3"]), "one copy of b2 in the order");
        }
    }

    #[test]
    fn two_peers_reinserting_one_block_show_it_once() {
        let mut initial = NoteData::default();
        let page0 = initial.content.pages[0].clone();
        let layer_id = page0.layers[1].id.clone();
        initial.content.pages[0].layers[1].blocks =
            vec![text_block("b1", "One"), text_block("b2", "Two"), text_block("b3", "Three")];

        let peer_a = CollabDoc::from_note(&initial).unwrap();
        let peer_b = CollabDoc::new();
        peer_b.apply_update(&peer_a.encode_full_state()).unwrap();

        // Both peers delete b2, and that is shared before either undoes it.
        let del = peer_a
            .apply_local_change(&change(&page0.id, removal(&layer_id, "b2", ids(&["b1", "b3"]))))
            .unwrap();
        peer_b.apply_update(&del).unwrap();

        // Both undo the delete at once, so each inserts b2 again.
        let upd_a = peer_a
            .apply_local_change(&change(&page0.id, added(&layer_id, text_block("b2", "Two"), ids(&["b1", "b2", "b3"]))))
            .unwrap();
        let upd_b = peer_b
            .apply_local_change(&change(&page0.id, added(&layer_id, text_block("b2", "Two"), ids(&["b1", "b2", "b3"]))))
            .unwrap();
        peer_a.apply_update(&upd_b).unwrap();
        peer_b.apply_update(&upd_a).unwrap();

        assert_eq!(raw_order(&peer_a, &layer_id).iter().filter(|id| *id == "b2").count(), 2);
        for doc in [&peer_a, &peer_b] {
            let note = doc.to_note(&State::default()).unwrap();
            assert_eq!(block_ids(&note, 0, 1), ids(&["b1", "b2", "b3"]));
        }
    }

    #[test]
    fn apply_update_reports_a_gap_until_the_missing_update_arrives() {
        let mut initial = NoteData::default();
        let page0 = initial.content.pages[0].clone();
        let layer_id = page0.layers[1].id.clone();
        initial.content.pages[0].layers[1].blocks.push(text_block("b1", "Base"));

        let peer_a = CollabDoc::from_note(&initial).unwrap();
        let base = peer_a.encode_full_state();

        // Two strokes, the second written after the first.
        let first = peer_a
            .apply_local_change(&change(&page0.id, added(&layer_id, text_block("s1", "One"), ids(&["b1", "s1"]))))
            .unwrap();
        let second = peer_a
            .apply_local_change(&change(&page0.id, added(&layer_id, text_block("s2", "Two"), ids(&["b1", "s1", "s2"]))))
            .unwrap();

        // A peer that gets the second update before the first is missing data.
        let peer_c = CollabDoc::new();
        assert!(!peer_c.apply_update(&base).unwrap());
        assert!(peer_c.apply_update(&second).unwrap(), "the second update depends on the first");
        // "s2" shows (a block the order does not place yet goes last), but "s1" cannot.
        let during_gap = block_ids(&peer_c.to_note(&State::default()).unwrap(), 0, 1);
        assert!(!during_gap.contains(&"s1".to_string()));

        assert!(!peer_c.apply_update(&first).unwrap(), "the gap is filled");
        assert_eq!(block_ids(&peer_c.to_note(&State::default()).unwrap(), 0, 1), ids(&["b1", "s1", "s2"]));
    }

    #[test]
    fn asset_manifest_is_written_once_and_survives_a_full_state_sync() {
        let peer_a = CollabDoc::from_note(&NoteData::default()).unwrap();
        let peer_b = CollabDoc::new();
        peer_b.apply_update(&peer_a.encode_full_state()).unwrap();

        let photo = asset_info("peer-a");
        let update = peer_a.register_assets(&[("photo1".into(), photo.clone())]).unwrap();
        peer_b.apply_update(&update).unwrap();
        assert_eq!(peer_b.asset_manifest(), vec![("photo1".to_string(), photo.clone())]);

        // A second registration of the same ID, by someone else, leaves the first in place.
        peer_a.register_assets(&[("photo1".into(), asset_info("peer-z"))]).unwrap();
        assert_eq!(peer_a.asset_manifest(), vec![("photo1".to_string(), photo.clone())]);

        // Two peers register one more ID at once: both end up with the same entry.
        let upd_a = peer_a.register_assets(&[("photo2".into(), asset_info("peer-a"))]).unwrap();
        let upd_b = peer_b.register_assets(&[("photo2".into(), asset_info("peer-b"))]).unwrap();
        peer_a.apply_update(&upd_b).unwrap();
        peer_b.apply_update(&upd_a).unwrap();
        assert_eq!(peer_a.asset_manifest(), peer_b.asset_manifest());
        assert_eq!(peer_a.asset_manifest().len(), 2);

        // A peer that joins later gets the manifest from the full state.
        let late = CollabDoc::new();
        late.apply_update(&peer_a.encode_full_state()).unwrap();
        assert_eq!(late.asset_manifest(), peer_a.asset_manifest());
    }

    #[test]
    fn an_attachment_is_registered_in_the_same_update_as_the_change() {
        let initial = NoteData::default();
        let page0 = initial.content.pages[0].clone();
        let layer_id = page0.layers[1].id.clone();
        let peer_a = CollabDoc::from_note(&initial).unwrap();
        let peer_b = CollabDoc::new();
        peer_b.apply_update(&peer_a.encode_full_state()).unwrap();

        let info = asset_info("peer-a");
        let update = peer_a
            .apply_local_change_with_assets(
                &change(&page0.id, added(&layer_id, text_block("s1", "Pic"), ids(&["s1"]))),
                &[("pic".into(), info.clone())],
            )
            .unwrap();
        let note_b = peer_b.apply_remote_update(&update, &State::default()).unwrap();
        assert_eq!(block_ids(&note_b, 0, 1), ids(&["s1"]));
        assert_eq!(peer_b.asset_manifest(), vec![("pic".to_string(), info)]);
    }

    #[test]
    fn asset_manifest_skips_entries_it_cannot_read_and_register_refuses_bad_ones() {
        let doc = CollabDoc::from_note(&NoteData::default()).unwrap();

        // A refused entry writes nothing: neither a bad ID nor a bad mime type gets in.
        assert!(matches!(
            doc.register_assets(&[("../escape".into(), asset_info("p"))]),
            Err(CollabError::InvalidAsset(_))
        ));
        let mut html = asset_info("p");
        html.mime = "text/html".into();
        let empty = CollabChange {
            page_id: String::new(),
            layers: vec![],
            pages: None,
        };
        assert!(matches!(
            doc.apply_local_change_with_assets(&empty, &[("ok".into(), html)]),
            Err(CollabError::InvalidAsset(_))
        ));
        assert!(doc.asset_manifest().is_empty());

        // Damage written in another format: bad JSON, and an ID this version does not accept.
        {
            let mut txn = doc.doc.transact_mut();
            let map = txn.get_or_insert_map(ROOT_ASSETS);
            map.insert(&mut txn, "junk", "{not json".to_string());
            map.insert(&mut txn, "bad id", serde_json::to_string(&asset_info("p")).unwrap());
            map.insert(&mut txn, "good", serde_json::to_string(&asset_info("p")).unwrap());
        }
        let listed: Vec<String> = doc.asset_manifest().into_iter().map(|(id, _)| id).collect();
        assert_eq!(listed, vec!["good".to_string()]);
    }
}
