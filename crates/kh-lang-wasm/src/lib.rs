use kh_lang_core::{Mode, Segmenter};
use wasm_bindgen::prelude::*;

fn segmenter(viterbi: bool) -> Segmenter {
    let mode = if viterbi { Mode::Viterbi } else { Mode::Bimm };
    Segmenter::builder().mode(mode).build()
}

#[wasm_bindgen]
pub fn segment(text: &str, viterbi: bool) -> Vec<String> {
    segmenter(viterbi)
        .segment(text)
        .into_iter()
        .map(|token| token.text)
        .collect()
}

#[wasm_bindgen]
pub fn clusters(text: &str) -> Vec<String> {
    kh_lang_core::clusters(text)
        .map(|cluster| cluster.text.to_owned())
        .collect()
}

#[wasm_bindgen]
pub fn normalize(text: &str) -> String {
    kh_lang_core::normalize(text).into_owned()
}

#[wasm_bindgen(js_name = splitSentences)]
pub fn split_sentences(text: &str) -> Vec<String> {
    kh_lang_core::split_sentences(text)
        .into_iter()
        .map(str::to_owned)
        .collect()
}

#[wasm_bindgen(js_name = insertZwsp)]
pub fn insert_zwsp(text: &str, viterbi: bool) -> String {
    segmenter(viterbi).insert_zwsp(text)
}
