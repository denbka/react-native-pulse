use crate::{
    model::*,
    store::{Result, Store},
};
use serde_json::json;

pub fn build() -> Result<Store> {
    let mut store = Store::open(":memory:")?;
    for b in [false, true] {
        let session = Session {
            id: if b { "demo-b" } else { "demo-a" }.into(),
            build: if b { "v1.9.0" } else { "v1.8.2" }.into(),
            device: "Pixel 8 Pro".into(),
            source: Source::Demo,
        };
        let mut events = vec![];
        let mut add = |at, data| events.push(Event { at, data });
        add(
            0,
            Data::Startup {
                ms: if b { 1240. } else { 1580. },
                kind: "Cold start".into(),
            },
        );
        let mut seed = if b { 123_u32 } else { 27 };
        let mut rand = || {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            seed as f64 / u32::MAX as f64
        };
        for i in 0..=120 {
            let t = i as f64;
            let ramp = 1. - (-t / 9.).exp();
            let bump =
                |x: f64, width: f64, height: f64| height * (-((t - x) / width).powi(2)).exp();
            let mem = if b {
                84. + 60. * ramp + 0.29 * t + bump(25., 5., 14.) + bump(47., 6., 25.)
                    - bump(59., 5., 8.)
                    + bump(79., 8., 19.)
                    + bump(105., 4., 11.)
                    + (t * 0.49).sin() * 3.
            } else {
                103. + 84. * ramp + 0.36 * t + bump(26., 6., 18.) + bump(46., 7., 35.)
                    - bump(61., 6., 9.)
                    + bump(77., 7., 23.)
                    + bump(105., 6., 24.)
                    + (t * 0.56).sin() * 4.
            };
            let fps = if b {
                59.9 - rand() * 1.7 - bump(47., 2., 6.) - bump(80., 3., 5.)
            } else {
                59. - rand() * 7. - bump(46., 3., 16.) - bump(79., 4., 10.) - bump(24., 4., 8.)
            };
            add(
                i * 1000,
                Data::Sample {
                    memory: Some(mem + rand() * 7.),
                    fps: Some(fps),
                },
            );
        }
        let screens = [
            ("Home", 328., 241.),
            ("ProductDetails", 452., 316.),
            ("Search", 281., 204.),
            ("Cart", 194., 218.),
            ("Checkout", 399., 285.),
            ("Profile", 226., 164.),
            ("Favorites", 212., 168.),
        ];
        for (i, (name, a, z)) in screens.iter().enumerate() {
            for j in 0..4 {
                let ms = if b { *z } else { *a } + [9., -21., -17., 29.][j];
                add(
                    1400 + i as u64 * 4100 + j as u64 * 30000,
                    Data::Screen {
                        name: name.to_string(),
                        ms,
                    },
                );
            }
        }
        let components = [
            ("ProductCard", 184, 126, "Props · price"),
            ("HomeScreen", 122, 84, "State · hook #2"),
            ("CartItem", 56, 72, "Props · quantity"),
            ("SearchBar", 95, 51, "Parent · HomeScreen"),
            ("TabBar", 58, 37, "Context · Theme"),
            ("PriceLabel", 53, 26, "Props · value"),
            ("Avatar", 31, 18, "Parent · Profile"),
            ("ReviewList", 33, 9, "State · hook #1"),
        ];
        for (i, (name, a, z, reason)) in components.iter().enumerate() {
            let n = if b { *z } else { *a };
            for j in 0..=n {
                let mount = j == 0;
                let at = 1000 + i as u64 * 71 + j * 117000 / n;
                add(
                    at,
                    Data::Render {
                        name: name.to_string(),
                        instance: i as u64 + 1,
                        commit: at / 20,
                        phase: if mount { Phase::Mount } else { Phase::Update },
                        ms: Some((1. + rand() * 6.) * if b { 0.78 } else { 1. }),
                        detail: Some(RenderDetail {
                            parent: Some(if i == 0 { "ProductList" } else { "App" }.into()),
                            self_ms: Some(0.6),
                            refs: if !mount && i == 0 && j % 5 == 1 {
                                vec!["style · same values".into()]
                            } else {
                                vec![]
                            },
                        }),
                        reasons: if mount {
                            vec![]
                        } else {
                            vec![if j % 5 == 1 { "Props · style" } else { reason }.to_string()]
                        },
                    },
                );
            }
        }
        for i in 0..5 {
            let at = 10000 + i * 20000;
            add(
                at,
                Data::Metric {
                    plugin: "Heap checkpoint".into(),
                    name: "ProductDetails".into(),
                    unit: "MiB".into(),
                    value: if b {
                        90. + i as f64 * 3.
                    } else {
                        102. + i as f64 * 7.
                    },
                },
            );
            add(
                at + 250,
                Data::Metric {
                    plugin: "JS thread".into(),
                    name: "Event loop delay".into(),
                    unit: "ms".into(),
                    value: if b {
                        60. + i as f64 * 9.
                    } else {
                        110. + i as f64 * 22.
                    },
                },
            );
        }
        add(
            4000,
            Data::Keychain {
                source: "Example · iOS".into(),
                count: 1,
                available: true,
                rows: vec![Metadata {
                    name: "#1".into(),
                    kind: "Generic password".into(),
                    protection: Some("When unlocked".into()),
                    algorithm: None,
                    bits: None,
                    auth: None,
                }],
            },
        );
        add(
            4001,
            Data::Keystore {
                source: "Example · Android".into(),
                count: 1,
                available: true,
                rows: vec![Metadata {
                    name: "#1".into(),
                    kind: "Key".into(),
                    protection: Some("Hardware".into()),
                    algorithm: Some("AES".into()),
                    bits: Some(256),
                    auth: Some(true),
                }],
            },
        );
        add(
            4112,
            Data::Storage {
                area: Some("storage".into()),
                name: "AsyncStorage".into(),
                operation: "setItem".into(),
                key: Some("catalog.sort".into()),
                ms: 2.8,
                ok: true,
                size: Some(5),
                value: json!("price"),
            },
        );
        add(
            6040,
            Data::Socket {
                url: "wss://api.example.test/live".into(),
                direction: "in".into(),
                body: json!({"topic":"inventory","productId":14,"count":8}),
            },
        );
        for i in 0..6 {
            for area in ["keystore", "keychain"] {
                let (name, op) = if i % 2 == 0 {
                    ("Auth · Keychain", "getGenericPassword")
                } else {
                    ("App · SecureStore", "getItemAsync")
                };
                add(
                    12000 + i * 9200,
                    Data::Storage {
                        area: Some(area.into()),
                        name: name.into(),
                        operation: op.into(),
                        key: None,
                        ms: 1.5 + i as f64 / 4.,
                        ok: true,
                        size: None,
                        value: serde_json::Value::Null,
                    },
                );
            }
        }
        for i in 0..15 {
            let path = ["products", "cart", "profile", "suggestions", "reviews"][i % 5];
            let failed = i == 8;
            add(
                1800 + i as u64 * 7210,
                Data::Network {
                    url: format!("https://api.example.test/v1/{path}"),
                    method: if path == "cart" { "POST" } else { "GET" }.into(),
                    status: if failed { 503 } else { 200 },
                    ms: 110. + rand() * 200.,
                    request: json!({"headers":{"Accept":"application/json","Authorization":"[redacted]"},"body":if path=="cart"{json!({"productId":14,"quantity":2})}else{json!(null)}}),
                    response: json!({"headers":{"content-type":"application/json"},"body":if failed{json!({"error":"Service unavailable"})}else{json!({"resource":path,"count":12})}}),
                },
            );
            add(
                2500 + i as u64 * 7210,
                Data::State {
                    plugin: "Redux".into(),
                    name: "cart/setQuantity".into(),
                    changes: json!({"quantity":{"from":i,"to":i+1}}),
                },
            );
            add(
                2800 + i as u64 * 7210,
                Data::Metric {
                    plugin: "Image cache".into(),
                    name: "Hit rate".into(),
                    unit: "%".into(),
                    value: if b { 90. } else { 78. } + rand() * 9.,
                },
            );
        }
        add(
            117985,
            Data::State {
                plugin: "Zustand".into(),
                name: "Catalog".into(),
                changes: if b {
                    json!({"selectedProduct":{"from":3,"to":14},"quantity":2})
                } else {
                    json!({"price":{"from":39,"to":35},"quantity":2})
                },
            },
        );
        add(59480,Data::Error{
            name:"Error".into(),
            message:"Could not load search suggestions (503)".into(),
            stack:Some("Error: Service unavailable\n    at fetchSuggestions (search.ts:42)\n    at SearchBar (SearchBar.tsx:19)".into())
        });
        events.sort_by_key(|e| e.at);
        let id = session.id.clone();
        store.insert(&Batch { session, events })?;
        let samples: Vec<_> = (0..180)
            .map(|i| {
                if i < 70 {
                    4
                } else if i < 115 {
                    5
                } else if i < 140 {
                    6
                } else if i < 165 {
                    7
                } else {
                    3
                }
            })
            .collect();
        let tree = crate::profile::cpu(&json!({"nodes":[
            {"id":1,"callFrame":{"functionName":"(root)"},"children":[2,3]},
            {"id":2,"callFrame":{"functionName":"renderRoot"},"children":[4,5]},
            {"id":3,"callFrame":{"functionName":"updateCart"},"children":[6,7]},
            {"id":4,"callFrame":{"functionName":"ProductList"}},
            {"id":5,"callFrame":{"functionName":"ProductCard"}},
            {"id":6,"callFrame":{"functionName":"formatPrice"}},
            {"id":7,"callFrame":{"functionName":"selectCart"}}
        ],"samples":samples}))?;
        store.save_profile(&id, &tree)?;
    }
    Ok(store)
}
