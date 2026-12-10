//! How a page is stored in its entry (format v11).
//!
//! Strokes hold most of a note's bytes: each point is three floats, and
//! serde_json writes each with up to nine digits. A stored page keeps the
//! points out of its JSON and writes them as whole numbers instead. Each
//! point's x and y are in hundredths of a unit, its pressure in thousandths,
//! each stored as the difference from the point before it in the same stroke
//! (from 0, 0, 0 for the first). A stroke's numbers form one flat array, and
//! the arrays of the page's strokes (layer order, then block order) are under
//! the page key `ink`. The strokes keep `"points": []` in the page's JSON.
//!
//! A page with no strokes is stored as its plain JSON, and an entry without
//! `ink` is a verbose page (what v11 files saved before this encoding hold),
//! which reads as it is. A page with strokes is named with `manifest::INK_SUFFIX`,
//! so a build without this encoding refuses the note rather than reading blank
//! strokes.
//!
//! `encode_page` and `decode_page` are the only way a page entry is written and
//! read. A written page counts `page_size` against the note's limit, a read one
//! `read_size`.

use std::io::{self, Write};

use serde::de::IgnoredAny;
use serde::{Deserialize, Deserializer, Serialize};

use crate::structs::data::{Block, Page, Point, Stroke};

/// Stored steps: x and y to 1/100 of a unit, pressure to 1/1000.
const XY_SCALE: f64 = 100.0;
const PRESSURE_SCALE: f64 = 1000.0;

/// The fewest bytes a point takes as verbose JSON: `{"x":0.0,"y":0.0,"pressure":0.0}`.
/// A read counts each point at this much, so a page of zero deltas (six bytes a
/// point stored) cannot read past the limit its verbose form would hit.
pub(crate) const MIN_VERBOSE_POINT_BYTES: u64 = 32;

/// A page as it is stored: its own fields, then `ink` if it has strokes. `Page`
/// must never gain an `ink` field of its own, or the key would be written twice.
#[derive(Serialize)]
struct Stored<'a> {
    #[serde(flatten)]
    page: &'a Page,
    #[serde(skip_serializing_if = "Option::is_none")]
    ink: Option<Vec<Vec<i64>>>,
}

/// The `ink` key of an entry, read as `T`. Absent gives `None`; an explicit
/// `null` is an error, since no writer produces one.
#[derive(Deserialize)]
#[serde(bound(deserialize = "T: Deserialize<'de>"))]
struct InkKey<T> {
    #[serde(default, deserialize_with = "present")]
    ink: Option<T>,
}

fn present<'de, T, D>(deserializer: D) -> Result<Option<T>, D::Error>
where
    T: Deserialize<'de>,
    D: Deserializer<'de>,
{
    T::deserialize(deserializer).map(Some)
}

fn ink_key<'a, T: Deserialize<'a>>(bytes: &'a [u8]) -> Result<Option<T>, String> {
    let InkKey { ink } = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
    Ok(ink)
}

/// Whether the page's entry holds `ink`: it has a stroke, even one with no
/// points. Decides the entry's name (`manifest::new_page_entry`).
pub(crate) fn has_ink(page: &Page) -> bool {
    page.layers
        .iter()
        .flat_map(|layer| layer.blocks.iter())
        .any(|block| matches!(block, Block::Stroke(_)))
}

/// The strokes of a page, in layer order, then block order.
fn strokes_mut(page: &mut Page) -> impl Iterator<Item = &mut Stroke> {
    page.layers
        .iter_mut()
        .flat_map(|layer| layer.blocks.iter_mut())
        .filter_map(|block| match block {
            Block::Stroke(stroke) => Some(stroke),
            _ => None,
        })
}

/// The entry bytes of `page`.
pub(crate) fn encode_page(page: &Page) -> Result<Vec<u8>, serde_json::Error> {
    let mut stored = page.clone();
    let ink: Vec<Vec<i64>> = strokes_mut(&mut stored)
        .map(|stroke| quantize(&std::mem::take(&mut stroke.points)))
        .collect();
    let ink = (!ink.is_empty()).then_some(ink);
    serde_json::to_vec(&Stored { page: &stored, ink })
}

/// The page an entry holds. A page with `ink` takes its points from it: the
/// arrays must match its strokes one for one, each holding whole points. The
/// numbers are counted before any point is built, and a page with more than
/// `max_points` is refused.
pub(crate) fn decode_page(bytes: &[u8], max_points: u64) -> Result<Page, String> {
    let mut page: Page = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
    // Counted as skipped values, which take no memory, so the count costs no
    // more than the parse it precedes.
    let Some(counted) = ink_key::<Vec<Vec<IgnoredAny>>>(bytes)? else {
        return Ok(page);
    };
    let count: usize = counted.iter().map(|array| array.len() / 3).sum();
    if count as u64 > max_points {
        return Err("it holds more points than the note's limit allows".into());
    }
    drop(counted);
    let ink = ink_key::<Vec<Vec<i64>>>(bytes)?.unwrap_or_default();

    let mut arrays = ink.iter();
    for stroke in strokes_mut(&mut page) {
        let deltas = arrays
            .next()
            .ok_or("it has fewer ink arrays than strokes")?;
        if deltas.len() % 3 != 0 {
            return Err("an ink array does not hold whole points".into());
        }
        stroke.points = points(deltas);
    }
    if arrays.next().is_some() {
        return Err("it has more ink arrays than strokes".into());
    }
    Ok(page)
}

/// The size a page counts for against a note's limit: the larger of its JSON
/// as a verbose page and its stored entry. The app holds pages verbose, so the
/// limit keeps measuring the size it always has. Counted without allocating.
pub(crate) fn page_size(page: &Page, stored: &[u8]) -> Result<u64, serde_json::Error> {
    let mut counter = Counter(0);
    serde_json::to_writer(&mut counter, page)?;
    Ok(counter.0.max(stored.len() as u64))
}

/// The size a page counts for against a note's limit on read: its stored bytes,
/// or its points at `MIN_VERBOSE_POINT_BYTES` each if that is more. Never more
/// than `page_size` of the same page, so a note that was saved reads back.
pub(crate) fn read_size(page: &Page, stored: &[u8]) -> u64 {
    let points: u64 = page
        .layers
        .iter()
        .flat_map(|layer| layer.blocks.iter())
        .map(|block| match block {
            Block::Stroke(stroke) => stroke.points.len() as u64,
            _ => 0,
        })
        .sum();
    (stored.len() as u64).max(points * MIN_VERBOSE_POINT_BYTES)
}

/// A writer that keeps no bytes, only counts them.
struct Counter(u64);

impl Write for Counter {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        self.0 += buf.len() as u64;
        Ok(buf.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

/// The points as stored numbers, each a difference from the one before.
fn quantize(points: &[Point]) -> Vec<i64> {
    let mut out = Vec::with_capacity(points.len() * 3);
    let mut prev = [0i64; 3];
    for p in points {
        let now = [
            (f64::from(p.x) * XY_SCALE).round() as i64,
            (f64::from(p.y) * XY_SCALE).round() as i64,
            (f64::from(p.pressure) * PRESSURE_SCALE).round() as i64,
        ];
        out.extend(now.iter().zip(&prev).map(|(n, p)| n.wrapping_sub(*p)));
        prev = now;
    }
    out
}

/// The points of stored numbers. `deltas.len()` is a multiple of 3.
fn points(deltas: &[i64]) -> Vec<Point> {
    let mut prev = [0i64; 3];
    let (triples, _) = deltas.as_chunks::<3>();
    let mut out = Vec::with_capacity(triples.len());
    for d in triples {
        for (p, d) in prev.iter_mut().zip(d) {
            *p = p.wrapping_add(*d);
        }
        out.push(Point {
            x: (prev[0] as f64 / XY_SCALE) as f32,
            y: (prev[1] as f64 / XY_SCALE) as f32,
            pressure: (prev[2] as f64 / PRESSURE_SCALE) as f32,
        });
    }
    out
}

/// A page with one stroke of `n` points sampled at pen rates, for tests of the
/// stored size and of the limits.
#[cfg(test)]
pub(crate) fn sample_stroke_page(id: &str, n: usize) -> Page {
    let points = (0..n)
        .map(|i| {
            let t = i as f32;
            Point {
                x: 100.0 + t * 0.21,
                y: 300.0 + 6.0 * (t * 0.02).sin(),
                pressure: 0.5 + 0.3 * (t * 0.05).sin(),
            }
        })
        .collect();
    let mut page = Page {
        id: id.into(),
        name: format!("Page {id}"),
        ..Page::default()
    };
    page.layers.last_mut().unwrap().blocks = vec![Block::Stroke(Stroke {
        id: format!("{id}-s"),
        points,
        color: "#000000".into(),
        thickness: 2.0,
        opacity: 1.0,
        smoothed: None,
        thinning: None,
        fill: None,
        fill_opacity: None,
        link: None,
    })];
    page
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::structs::data::{BlockLink, Layer, MathBlock, TapeBlock, TextBlock, TextRun};

    fn decode(bytes: &[u8]) -> Result<Page, String> {
        decode_page(bytes, u64::MAX)
    }

    fn stroke(id: &str, points: Vec<Point>) -> Block {
        Block::Stroke(Stroke {
            id: id.into(),
            points,
            color: "#000000".into(),
            thickness: 2.0,
            opacity: 1.0,
            smoothed: None,
            thinning: None,
            fill: None,
            fill_opacity: None,
            link: None,
        })
    }

    fn pt(x: f32, y: f32, pressure: f32) -> Point {
        Point { x, y, pressure }
    }

    /// Strokes in the page's last layer, and an empty layer after it.
    fn inked_page(strokes: Vec<Vec<Point>>) -> Page {
        let mut page = Page {
            id: "p".into(),
            name: "Inked".into(),
            ..Page::default()
        };
        let blocks = strokes
            .into_iter()
            .enumerate()
            .map(|(i, points)| stroke(&format!("s{i}"), points))
            .collect();
        page.layers.last_mut().unwrap().blocks = blocks;
        page.layers.push(Layer::new("Second".into()));
        page
    }

    /// Deterministic points with awkward values: negatives, a y near 200000,
    /// exact halves of a step, and values that are not on any step.
    fn sample_points(n: usize, seed: u64) -> Vec<Point> {
        let mut state = seed | 1;
        let mut next = move || {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            (state % 1_000_000) as f32 / 1_000_000.0
        };
        let mut out: Vec<Point> = (0..n)
            .map(|_| pt(next() * 900.0 - 300.0, 199_000.0 + next() * 1_500.0, next()))
            .collect();
        if n >= 4 {
            out[0] = pt(0.125, -0.125, 0.375);
            out[1] = pt(-0.125, 1234.567, 0.0005);
            out[2] = pt(0.0, 200_000.0, 1.0);
            out[3] = pt(-5.0, -4321.0, 0.9995);
        }
        out
    }

    fn points_of(page: &Page) -> Vec<Point> {
        page.layers
            .iter()
            .flat_map(|l| l.blocks.iter())
            .flat_map(|b| match b {
                Block::Stroke(s) => s.points.clone(),
                _ => Vec::new(),
            })
            .collect()
    }

    /// The gap between `v` and the next f32 above it, in f64.
    fn spacing(v: f32) -> f64 {
        let a = v.abs();
        f64::from(f32::from_bits(a.to_bits() + 1) - a)
    }

    #[test]
    fn points_come_back_within_one_step() {
        // The last point is the worst case found for the bound: x is the f32
        // 16384.044921875, where one f32 spacing is 2^-9.
        let mut first = sample_points(300, 7);
        first.push(pt(16384.045, 20000.008, 0.5));
        let page = inked_page(vec![first, sample_points(40, 99)]);
        let back = decode(&encode_page(&page).unwrap()).unwrap();
        let (before, after) = (points_of(&page), points_of(&back));
        assert_eq!(before.len(), after.len());

        for (p, q) in before.iter().zip(&after) {
            // Rounding to the step gives half a step; the f32 the decoder
            // returns can add half of one f32 spacing more. Where the spacing is
            // 2^-9 (about 16384) the error reaches 0.00586, past 0.005, so the
            // bound is not the larger of 0.005 and the spacing.
            let x_bound = 0.005 + spacing(p.x) / 2.0;
            let y_bound = 0.005 + spacing(p.y) / 2.0;
            let pressure_bound = 0.0005 + spacing(p.pressure) / 2.0;
            assert!(
                (f64::from(p.x) - f64::from(q.x)).abs() <= x_bound,
                "x {} -> {}",
                p.x,
                q.x
            );
            assert!(
                (f64::from(p.y) - f64::from(q.y)).abs() <= y_bound,
                "y {} -> {}",
                p.y,
                q.y
            );
            assert!(
                (f64::from(p.pressure) - f64::from(q.pressure)).abs() <= pressure_bound,
                "pressure {} -> {}",
                p.pressure,
                q.pressure
            );
        }
    }

    #[test]
    fn encoding_round_trips_byte_for_byte() {
        let page = inked_page(vec![sample_points(200, 3), vec![], sample_points(5, 11)]);
        let first = encode_page(&page).unwrap();
        let again = encode_page(&decode(&first).unwrap()).unwrap();
        assert_eq!(first, again);
    }

    #[test]
    fn a_page_without_strokes_is_its_plain_json() {
        let page = Page {
            id: "plain".into(),
            name: "Plain".into(),
            ..Page::default()
        };
        let stored = encode_page(&page).unwrap();
        assert_eq!(stored, serde_json::to_vec(&page).unwrap());
        assert!(!String::from_utf8(stored).unwrap().contains("\"ink\""));
    }

    #[test]
    fn a_verbose_page_reads_as_it_was() {
        let page = inked_page(vec![sample_points(30, 5)]);
        let verbose = serde_json::to_vec(&page).unwrap();
        let back = decode(&verbose).unwrap();
        assert_eq!(serde_json::to_vec(&back).unwrap(), verbose);
    }

    #[test]
    fn mismatched_ink_is_refused() {
        let page = inked_page(vec![sample_points(4, 1), sample_points(4, 2)]);
        let stored: serde_json::Value =
            serde_json::from_slice(&encode_page(&page).unwrap()).unwrap();
        let with_ink = |ink: serde_json::Value| {
            let mut v = stored.clone();
            v["ink"] = ink;
            serde_json::to_vec(&v).unwrap()
        };
        let good = stored["ink"].clone();
        assert!(decode(&with_ink(good.clone())).is_ok());

        let fewer = good.as_array().unwrap()[..1].to_vec();
        assert!(
            decode(&with_ink(serde_json::json!(fewer))).is_err(),
            "fewer arrays"
        );

        let mut more = good.as_array().unwrap().clone();
        more.push(serde_json::json!([]));
        assert!(
            decode(&with_ink(serde_json::json!(more))).is_err(),
            "more arrays"
        );

        let split = serde_json::json!([[1, 2], good[1].clone()]);
        assert!(decode(&with_ink(split)).is_err(), "not whole points");

        assert!(
            decode(&with_ink(serde_json::json!([]))).is_err(),
            "no arrays at all"
        );

        assert!(decode(&with_ink(serde_json::Value::Null)).is_err(), "null");
    }

    #[test]
    fn a_stroke_with_no_points_still_holds_ink() {
        assert!(has_ink(&inked_page(vec![vec![]])));
        let plain = Page {
            id: "plain".into(),
            ..Page::default()
        };
        assert!(!has_ink(&plain));
    }

    /// Strokes in two layers, with a text block between two strokes of the
    /// first: each stroke must come back with its own points, in its own place.
    #[test]
    fn strokes_in_two_layers_keep_their_own_points() {
        let (a, b, c) = (
            sample_points(20, 1),
            sample_points(7, 2),
            sample_points(3, 3),
        );
        let mut page = inked_page(vec![]);
        let n = page.layers.len();
        let text = Block::Text(TextBlock {
            id: "t".into(),
            x: 0.0,
            y: 0.0,
            width: 100.0,
            text: "between".into(),
            font_size: 16.0,
            color: "#000".into(),
            rotation: None,
            font_family: None,
            align: None,
            runs: None,
            link: None,
        });
        page.layers[n - 2].blocks = vec![stroke("a", a.clone()), text, stroke("b", b.clone())];
        page.layers[n - 1].blocks = vec![stroke("c", c.clone())];

        let back = decode(&encode_page(&page).unwrap()).unwrap();
        assert_eq!(
            back.layers[n - 2].blocks.len(),
            3,
            "the text block stays in place"
        );
        let got = stroke_points(&back);
        let want = [("a", &a), ("b", &b), ("c", &c)];
        assert_eq!(got.len(), want.len());
        for ((id, got), (want_id, want)) in got.iter().zip(want) {
            assert_eq!(id.as_str(), want_id);
            assert_eq!(got.len(), want.len(), "points of {id}");
            for (p, q) in want.iter().zip(got) {
                assert!((f64::from(p.x) - f64::from(q.x)).abs() <= 0.02, "{id}: x");
                assert!((f64::from(p.y) - f64::from(q.y)).abs() <= 0.02, "{id}: y");
                assert!(
                    (f64::from(p.pressure) - f64::from(q.pressure)).abs() <= 0.001,
                    "{id}: pressure"
                );
            }
        }
    }

    fn run(text: &str, math: bool) -> TextRun {
        TextRun {
            text: text.into(),
            bold: false,
            italic: false,
            underline: false,
            strikethrough: false,
            color: None,
            font_size: None,
            font_family: None,
            math,
        }
    }

    /// A page whose v11 blocks sit between its strokes: a linked stroke, a
    /// tape, a formula, a linked text box with a formula run, and a plain stroke.
    fn mixed_page() -> Page {
        let mut page = Page {
            id: "mixed".into(),
            name: "Mixed".into(),
            ..Page::default()
        };
        let linked = Block::Stroke(Stroke {
            id: "a".into(),
            points: sample_points(12, 4),
            color: "#000000".into(),
            thickness: 2.0,
            opacity: 1.0,
            smoothed: None,
            thinning: None,
            fill: None,
            fill_opacity: None,
            link: Some(BlockLink {
                id: "g".into(),
                note: None,
                page: Some("p9".into()),
                label: "Other page".into(),
            }),
        });
        let tape = Block::Tape(TapeBlock {
            id: "k".into(),
            card_id: "c1".into(),
            x: 1.0,
            y: 2.0,
            width: 40.0,
            height: 90.0,
            rotation: Some(0.25),
            color: "#ffcc00".into(),
        });
        let math = Block::Math(MathBlock {
            id: "m".into(),
            x: 10.0,
            y: 20.0,
            width: 60.0,
            height: 24.0,
            latex: r"\sum_{i=1}^n i".into(),
            font_size: 20.0,
            color: "#000000".into(),
            rotation: None,
            inline: None,
        });
        let text = Block::Text(TextBlock {
            id: "t".into(),
            x: 0.0,
            y: 0.0,
            width: 100.0,
            text: "x=2".into(),
            font_size: 16.0,
            color: "#000".into(),
            rotation: None,
            font_family: None,
            align: None,
            runs: Some(vec![run("x=", false), run("2", true)]),
            link: Some(BlockLink {
                id: "g2".into(),
                note: Some("notebook-id".into()),
                page: None,
                label: "Notebook".into(),
            }),
        });
        let plain = stroke("b", sample_points(5, 9));
        page.layers.last_mut().unwrap().blocks = vec![linked, tape, math, text, plain];
        page
    }

    /// Each new block comes back with its fields, in its place between the
    /// strokes, and the compact entry is the same again when it is written.
    #[test]
    fn new_blocks_between_strokes_round_trip_in_place() {
        let page = mixed_page();
        let stored = encode_page(&page).unwrap();
        let mut back = decode(&stored).unwrap();

        let ids: Vec<&str> = back
            .layers
            .last()
            .unwrap()
            .blocks
            .iter()
            .map(Block::id)
            .collect();
        assert_eq!(ids, ["a", "k", "m", "t", "b"]);
        assert_eq!(
            back.layers.last().unwrap().blocks[0]
                .link()
                .unwrap()
                .page
                .as_deref(),
            Some("p9")
        );
        assert_eq!(
            back.layers.last().unwrap().blocks[3]
                .link()
                .unwrap()
                .note
                .as_deref(),
            Some("notebook-id")
        );
        assert_eq!(stroke_points(&back)[0].1.len(), 12);
        assert_eq!(stroke_points(&back)[1].1.len(), 5);
        assert_eq!(encode_page(&back).unwrap(), stored, "the same bytes again");

        // Points are quantised, so they are compared apart from the rest.
        let mut expected = page.clone();
        for s in strokes_mut(&mut expected) {
            s.points.clear();
        }
        for s in strokes_mut(&mut back) {
            s.points.clear();
        }
        assert_eq!(to_json(&back), to_json(&expected));
    }

    fn to_json(page: &Page) -> serde_json::Value {
        serde_json::to_value(page).unwrap()
    }

    /// A page with no strokes holds no ink, so its entry stays plain JSON.
    #[test]
    fn a_tape_and_formula_alone_are_not_ink() {
        let mut page = mixed_page();
        let blocks = &mut page.layers.last_mut().unwrap().blocks;
        blocks.retain(|b| !matches!(b, Block::Stroke(_)));
        assert!(!has_ink(&page));
        assert_eq!(
            encode_page(&page).unwrap(),
            serde_json::to_vec(&page).unwrap()
        );
    }

    /// Each stroke's id and points, in layer then block order.
    fn stroke_points(page: &Page) -> Vec<(String, Vec<Point>)> {
        page.layers
            .iter()
            .flat_map(|layer| layer.blocks.iter())
            .filter_map(|block| match block {
                Block::Stroke(s) => Some((s.id.clone(), s.points.clone())),
                _ => None,
            })
            .collect()
    }

    /// `Stored` writes `ink` beside a page's own fields. A `Page` that wrote an
    /// `ink` key of its own would give the entry two, so none may come out.
    #[test]
    fn a_page_never_writes_an_ink_key_of_its_own() {
        let stored = encode_page(&inked_page(vec![sample_points(3, 1)])).unwrap();
        let page: Page = serde_json::from_slice(&stored).unwrap();
        let value = serde_json::to_value(&page).unwrap();
        assert!(value.get("ink").is_none(), "{value}");
    }

    #[test]
    fn the_read_minimum_is_at_most_the_smallest_verbose_point() {
        // The smallest point is zeros: `{"x":0.0,"y":0.0,"pressure":0.0}`.
        let zero = Point {
            x: 0.0,
            y: 0.0,
            pressure: 0.0,
        };
        let verbose = serde_json::to_vec(&zero).unwrap().len() as u64;
        assert!(MIN_VERBOSE_POINT_BYTES <= verbose, "{verbose} bytes");
    }

    /// Zero deltas are six bytes a point stored, far under the verbose size, so
    /// a read must count the points: a limit below them refuses the page before
    /// any point is built.
    #[test]
    fn zero_delta_points_count_against_the_limit() {
        let page = inked_page(vec![vec![pt(0.0, 0.0, 0.0); 1000]]);
        let bytes = encode_page(&page).unwrap();
        assert!(
            (bytes.len() as u64) < 1000 * MIN_VERBOSE_POINT_BYTES,
            "{} bytes",
            bytes.len()
        );
        let err = decode_page(&bytes, 999).unwrap_err();
        assert!(err.contains("more points"), "{err}");
        let back = decode_page(&bytes, 1000).unwrap();
        assert_eq!(stroke_points(&back)[0].1.len(), 1000);
    }

    /// A long, smooth stroke, sampled at pen rates, stays under 12 bytes a point.
    #[test]
    fn a_long_stroke_takes_at_most_12_bytes_per_point() {
        let n = 5_000;
        let points: Vec<Point> = (0..n)
            .map(|i| {
                let t = i as f32;
                pt(
                    120.0 + t * 0.21 + 2.5 * (t * 0.03).sin(),
                    300.0 + 8.0 * (t * 0.011).sin() + 0.5 * (t * 0.7).cos(),
                    0.5 + 0.35 * (t * 0.02).sin(),
                )
            })
            .collect();
        let page = inked_page(vec![points]);
        let stored = encode_page(&page).unwrap();
        let per_point = stored.len() as f64 / f64::from(n as u32);
        assert!(per_point <= 12.0, "{per_point:.2} bytes a point");
    }

    #[test]
    fn page_size_counts_the_verbose_json_not_the_stored_bytes() {
        let page = sample_stroke_page("p", 500);
        let stored = encode_page(&page).unwrap();
        let verbose = serde_json::to_vec(&page).unwrap().len() as u64;
        assert!(stored.len() as u64 * 3 < verbose, "stored far smaller");
        assert_eq!(page_size(&page, &stored).unwrap(), verbose);
        let filler = vec![0u8; verbose as usize + 7];
        assert_eq!(
            page_size(&page, &filler).unwrap(),
            verbose + 7,
            "a longer entry counts"
        );
    }
}
