use super::*;
use std::fs;

fn new_project(text: &str) -> (tempfile::TempDir, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let entry = dir.path().join("index.tsx");
    fs::write(&entry, text).unwrap();
    fs::write(
        dir.path().join("package.json"),
        r#"{"name":"@local/shop","version":"2.1","dependencies":{"react-native":"*"}}"#,
    )
    .unwrap();
    (dir, entry)
}

const DEFAULT: u16 = pulse_rn::DEFAULT_PORT;

#[test]
fn preview_then_install_reload_update_and_remove_are_lossless() {
    for text in [
        "import './app'",
        "export default 1;\n",
        "﻿#!/usr/bin/env node\r\n'use strict';\r\nimport './écran'\r\n",
        "// @flow\nAppRegistry.registerComponent('Shop', () => App)",
    ] {
        let (dir, entry) = new_project(text);
        let sdk = dir.path().join("pulse-rn");
        let preview = Plan::preview(&entry, DEFAULT).unwrap();
        let data = preview.summary();
        assert_eq!(data["entry"], "index.tsx");
        assert_eq!(data["build"], "@local/shop 2.1");
        assert_eq!(data["installed"], false);
        assert!(data["app"].as_str().unwrap().starts_with("project."));
        assert!(!data.to_string().contains(dir.path().to_str().unwrap()));
        assert!(!sdk.exists());
        assert_eq!(fs::read_to_string(&entry).unwrap(), text);
        preview.apply(Action::Install).unwrap();
        assert_eq!(
            fs::read(sdk.join("agent.js")).unwrap(),
            pulse_rn::standalone_agent()
        );
        assert_eq!(
            fs::read(sdk.join("agent.d.ts")).unwrap(),
            pulse_rn::STANDALONE_TYPES
        );
        assert!(!fs::read_to_string(sdk.join("index.js"))
            .unwrap()
            .contains("endpoint"));
        let linked = fs::read_to_string(&entry).unwrap();
        assert!(linked.starts_with(text));
        assert_eq!(linked.matches("./pulse-rn/index").count(), 1);
        assert!(linked.contains("if (__DEV__)"));
        if text.contains("\r\n") {
            assert!(!linked.replace("\r\n", "").contains('\n'))
        }
        let current = Plan::preview(&entry, DEFAULT).unwrap();
        assert_eq!(current.summary()["installed"], true);
        assert_eq!(current.summary()["updatable"], false);
        assert!(current.apply(Action::Install).is_err());
        let next = Plan::preview(&entry, 8001).unwrap();
        assert_eq!(next.summary()["updatable"], true);
        assert_eq!(next.summary()["app"], data["app"]);
        next.apply(Action::Update).unwrap();
        assert!(fs::read_to_string(sdk.join("index.js"))
            .unwrap()
            .contains("127.0.0.1:8001"));
        assert_eq!(fs::read_to_string(&entry).unwrap(), linked);
        Plan::preview(&entry, 8001)
            .unwrap()
            .apply(Action::Remove)
            .unwrap();
        assert_eq!(fs::read_to_string(&entry).unwrap(), text);
        assert!(!sdk.exists());
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 2);
    }
}

#[test]
fn plans_are_one_use_bound_to_native_selection_and_discarded_on_navigation() {
    let (_dir, entry) = new_project("import './shop'");
    let state = Setup::new(DEFAULT, false).unwrap();
    let first = state.begin();
    let second = state.begin();
    assert_eq!(state.select(first, entry.clone()).unwrap_err(), "stale");
    state.select(second, entry.clone()).unwrap();
    state.cancel();
    assert_eq!(state.apply(second, Action::Install).unwrap_err(), "stale");
    let last = state.begin();
    state.select(last, entry.clone()).unwrap();
    assert_eq!(state.apply(second, Action::Install).unwrap_err(), "stale");
    state.apply(last, Action::Install).unwrap();
    assert_eq!(state.apply(last, Action::Remove).unwrap_err(), "stale");
    assert!(entry.with_file_name("pulse-rn").is_dir());
    for req in [
        r#"{"op":"pick","file":"x"}"#,
        r#"{"op":"apply","action":"install","revision":4,"path":"x"}"#,
    ] {
        assert!(serde_json::from_str::<Request>(req).is_err());
    }
}

#[test]
fn reject_stale_entry_manifest_and_external_collisions() {
    for name in ["index.tsx", "package.json", "pulse-rn"] {
        let (dir, entry) = new_project("import './shop'");
        let plan = Plan::preview(&entry, DEFAULT).unwrap();
        fs::write(dir.path().join(name), "external edit").unwrap();
        assert_eq!(plan.apply(Action::Install).unwrap_err(), "stale");
        assert_eq!(
            fs::read_to_string(dir.path().join(name)).unwrap(),
            "external edit"
        );
        assert!(!dir.path().join("pulse-rn").is_dir())
    }
}

#[test]
fn modified_or_unexpected_files_and_manual_integration_survive() {
    for marker in [
        "import 'lib/pulse'",
        "import './pulse-rn'",
        "require('@madreir/react-native-pulse')",
    ] {
        let (_dir, entry) = new_project(marker);
        assert!(matches!(Plan::preview(&entry, DEFAULT), Err("existing")));
    }
    for file in [
        "index.js",
        "index.d.ts",
        "agent.js",
        "agent.d.ts",
        "notes.txt",
    ] {
        let (dir, entry) = new_project("export default 1");
        Plan::preview(&entry, DEFAULT)
            .unwrap()
            .apply(Action::Install)
            .unwrap();
        let stale = Plan::preview(&entry, DEFAULT).unwrap();
        let path = dir.path().join("pulse-rn").join(file);
        fs::write(&path, "external change").unwrap();
        assert_eq!(stale.apply(Action::Remove).unwrap_err(), "stale");
        assert!(matches!(Plan::preview(&entry, DEFAULT), Err("modified")));
        assert_eq!(fs::read_to_string(path).unwrap(), "external change");
        assert!(fs::read_to_string(entry).unwrap().contains("Pulse RN"));
    }
}

#[cfg(unix)]
#[test]
fn refuse_symlinks_and_preserve_file_mode() {
    use std::os::unix::fs::{symlink, PermissionsExt};
    let (dir, entry) = new_project("export default 1");
    let alias = dir.path().join("alias.ts");
    symlink(&entry, &alias).unwrap();
    assert!(Plan::preview(&alias, DEFAULT).is_err());
    let sdk = dir.path().join("pulse-rn");
    symlink(dir.path(), &sdk).unwrap();
    assert!(Plan::preview(&entry, DEFAULT).is_err());
    fs::remove_file(&sdk).unwrap();
    fs::set_permissions(&entry, fs::Permissions::from_mode(0o750)).unwrap();
    Plan::preview(&entry, DEFAULT)
        .unwrap()
        .apply(Action::Install)
        .unwrap();
    assert_eq!(
        fs::metadata(&entry).unwrap().permissions().mode() & 0o777,
        0o750
    );
    fs::remove_file(sdk.join("agent.js")).unwrap();
    symlink(&entry, sdk.join("agent.js")).unwrap();
    assert!(Plan::preview(&entry, DEFAULT).is_err());
}

#[test]
fn keep_edits_around_a_reformatted_link_in_a_nested_entry() {
    for original in [
        "export default 1;",
        "export default 1;\n",
        "export default 1;\r\n",
    ] {
        let (dir, _) = new_project(original);
        let nested = dir.path().join("src");
        fs::create_dir(&nested).unwrap();
        let entry = nested.join("App.tsx");
        fs::write(&entry, original).unwrap();
        let plan = Plan::preview(&entry, DEFAULT).unwrap();
        assert_eq!(
            plan.summary()["entry"],
            std::path::Path::new("src")
                .join("App.tsx")
                .to_string_lossy()
                .as_ref()
        );
        plan.apply(Action::Install).unwrap();
        let formatted = fs::read_to_string(&entry)
            .unwrap()
            .replace('\'', "\"")
            .replace("; //", " //");
        let text = format!("// Note\n{formatted}export const more = 42;\n");
        fs::write(&entry, text).unwrap();
        Plan::preview(&entry, DEFAULT)
            .unwrap()
            .apply(Action::Remove)
            .unwrap();
        assert_eq!(
            fs::read_to_string(&entry).unwrap().replace("\r\n", "\n"),
            "// Note\nexport default 1;\nexport const more = 42;\n"
        );
    }
}

#[test]
fn skip_config_files_manual_sdk_and_non_react_native_projects() {
    let (dir, entry) = new_project("import './app'");
    for name in [
        "global.d.ts",
        "index.test.ts",
        "app.config.js",
        "index.spec.tsx",
        "metro.config.js",
        "node_modules/app/index.js",
    ] {
        let path = dir.path().join(name);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, "export default 1").unwrap();
        assert!(matches!(Plan::preview(&path, DEFAULT), Err("entry")));
    }
    let pkg = dir.path().join("package.json");
    for invalid in [
        r#"{"name":"web"}"#,
        r#"{"name":"secret\ncode","dependencies":{"react-native":"*"}}"#,
        "invalid",
    ] {
        fs::write(&pkg, invalid).unwrap();
        assert!(matches!(Plan::preview(&entry, DEFAULT), Err("manifest")));
    }
    fs::write(&pkg,r#"{"name":"shop","dependencies":{"expo":"*"},"devDependencies":{"@madreir/react-native-pulse":"*"}}"#).unwrap();
    assert!(matches!(Plan::preview(&entry, DEFAULT), Err("existing")));
    fs::write(&pkg, r#"{"name":"shop","dependencies":{"expo":"*"}}"#).unwrap();
    assert!(Plan::preview(&entry, DEFAULT).is_ok());
    fs::write(dir.path().join("pulse-rn.js"), "// custom agent").unwrap();
    assert!(matches!(Plan::preview(&entry, DEFAULT), Err("existing")));
}

#[test]
fn same_display_name_gets_distinct_project_ids_and_no_implicit_write() {
    let (dir, first) = new_project("import './app'");
    let (other, second) = new_project("import './app'");
    let a = Plan::preview(&first, DEFAULT).unwrap().summary();
    let b = Plan::preview(&second, DEFAULT).unwrap().summary();
    assert_ne!(a["app"], b["app"]);
    assert_eq!(a["build"], b["build"]);
    for project in [dir, other] {
        assert_eq!(fs::read_dir(project.path()).unwrap().count(), 2)
    }
}

#[test]
fn imports_from_managed_sdk_allow_updates_but_block_its_removal() {
    let (dir, entry) = new_project("import './shop'");
    Plan::preview(&entry, DEFAULT)
        .unwrap()
        .apply(Action::Install)
        .unwrap();
    let linked = fs::read_to_string(&entry).unwrap();
    let next = format!("import {{ pulse }} from './pulse-rn/index'\n{linked}");
    fs::write(&entry, &next).unwrap();
    let plan = Plan::preview(&entry, 7392).unwrap();
    assert_eq!(plan.summary()["referenced"], true);
    plan.apply(Action::Update).unwrap();
    assert_eq!(fs::read_to_string(&entry).unwrap(), next);
    assert!(Plan::preview(&entry, 7392)
        .unwrap()
        .apply(Action::Remove)
        .is_err());
    assert!(dir.path().join("pulse-rn/index.js").exists());
    fs::write(&entry, linked).unwrap();
    Plan::preview(&entry, 7392)
        .unwrap()
        .apply(Action::Remove)
        .unwrap();
}

#[test]
fn git_line_ending_conversion_is_compatible_but_still_expires_an_open_plan() {
    let (dir, entry) = new_project("import './shop'");
    Plan::preview(&entry, DEFAULT)
        .unwrap()
        .apply(Action::Install)
        .unwrap();
    let plan = Plan::preview(&entry, DEFAULT).unwrap();
    let sdk = dir.path().join("pulse-rn");
    for name in files::NAMES {
        let path = sdk.join(name);
        let text = fs::read_to_string(&path)
            .unwrap()
            .replace("\r\n", "\n")
            .replace('\n', "\r\n");
        fs::write(path, text).unwrap();
    }
    assert_eq!(plan.apply(Action::Remove).unwrap_err(), "stale");
    let preview = Plan::preview(&entry, DEFAULT).unwrap();
    assert_eq!(preview.summary()["updatable"], false);
    Plan::preview(&entry, 7392)
        .unwrap()
        .apply(Action::Update)
        .unwrap();
    assert!(fs::read_to_string(sdk.join("index.js"))
        .unwrap()
        .ends_with("\r\n"));
    Plan::preview(&entry, 7392)
        .unwrap()
        .apply(Action::Remove)
        .unwrap();
}
