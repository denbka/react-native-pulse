use super::*;
use serde_json::json;
use std::path::Path;

const PORT: u16 = 45123;
const EMPTY: &str = "List of devices attached\r\n\r\n";
const ONE: &str = "List of devices attached\nprivate device model:Phone_One transport_id:5";
const TWO: &str = "List of devices attached\r\nprivate device model:Pixel transport_id:5\r\nother device model:Pixel transport_id:6\r\n";
const FREE: &str = "host-8 tcp:8081 tcp:8081\ntcp:4242 tcp:45123\n";
const READY: &str = "host-8 tcp:45123 tcp:45123\n";
const TAKEN: &str = "host-8 tcp:45123 tcp:9000\n";
const LIST: &[&str] = &["devices", "-l"];
const ROUTES: &[&str] = &["-t", "5", "reverse", "--list"];
const BIND: &[&str] = &[
    "-t",
    "5",
    "reverse",
    "--no-rebind",
    "tcp:45123",
    "tcp:45123",
];

fn run(
    state: &mut Connections,
    request: Request,
    commands: &[(&[&str], Result<&str>)],
) -> Result<Value> {
    let mut expected = commands.iter();
    let result = state.run(PORT, request, |args| {
        let (command, output) = expected
            .next()
            .unwrap_or_else(|| panic!("Unexpected ADB call {args:?}"));
        assert_eq!(args, *command);
        output.map(String::from)
    });
    assert!(expected.next().is_none(), "Missing ADB call");
    result
}
fn free() -> Connections {
    let mut state = Connections::default();
    let list = run(
        &mut state,
        Request::List {},
        &[(LIST, Ok(ONE)), (ROUTES, Ok(FREE))],
    )
    .unwrap();
    assert_eq!(
        list,
        json!({"port":PORT,"revision":1,"devices":[{"model":"Phone One","transport":5,"status":"free"}]})
    );
    state
}
fn connect() -> Request {
    Request::Connect {
        revision: 1,
        transport: 5,
    }
}

#[test]
fn ipc_accepts_only_list_and_a_numeric_selection() {
    for input in [
        json!({"op":"list","port":4242}),
        json!({"op":"connect","revision":1,"transport":1,"serial":"device"}),
        json!({"op":"connect","revision":1,"transport":"5 --remove-all"}),
        json!({"op":"connect","transport":5}),
        json!({"op":"reverse"}),
    ] {
        assert!(serde_json::from_value::<Request>(input).is_err());
    }
    for input in [
        json!({"op":"list"}),
        json!({"op":"connect","revision":1,"transport":1}),
    ] {
        assert!(serde_json::from_value::<Request>(input).is_ok());
    }
}

#[test]
fn disconnected_devices_are_explained_without_access_or_serials() {
    let mut state = Connections::default();
    let empty = run(&mut state, Request::List {}, &[(LIST, Ok(EMPTY))]).unwrap();
    assert_eq!(empty["devices"], json!([]));
    let output = "List of devices attached\nabc unauthorized transport_id:4\nsecret offline transport_id:5\nhidden no permissions transport_id:6\nprivate device model:private\nf device model:Tablet transport_id:0";
    let list = run(&mut state, Request::List {}, &[(LIST, Ok(output))]).unwrap();
    assert_eq!(
        list["devices"],
        json!([
            {"status":"unauthorized","model":"Android","transport":4},
            {"status":"offline","model":"Android","transport":5},
            {"status":"unavailable","model":"Android","transport":6},
            {"status":"unsupported","model":"Android","transport":null},
            {"status":"unsupported","model":"Tablet","transport":null}
        ])
    );
    assert_eq!(
        run(
            &mut state,
            Request::Connect {
                revision: 2,
                transport: 5
            },
            &[]
        ),
        Err("stale")
    );
}

#[test]
fn two_matching_models_only_bind_the_selected_transport_and_verify_the_result() {
    let mut state = Connections::default();
    let other: &[&str] = &["-t", "6", "reverse", "--list"];
    let cmds = [(LIST, Ok(TWO)), (ROUTES, Ok(FREE)), (other, Ok(FREE))];
    let list = run(&mut state, Request::List {}, &cmds).unwrap();
    assert!(!list.to_string().contains("private"));
    assert!(!list.to_string().contains("other"));
    assert_eq!(list["devices"][1]["transport"], 6);
    let list = run(
        &mut state,
        connect(),
        &[
            cmds[0],
            cmds[1],
            (BIND, Ok("")),
            (ROUTES, Ok(READY)),
            cmds[2],
        ],
    )
    .unwrap();
    assert_eq!(list["devices"][0]["status"], "ready");
    assert_eq!(list["devices"][1]["status"], "free");
    assert_eq!(run(&mut state, connect(), &[]), Err("stale"));
    assert_eq!(
        run(
            &mut state,
            Request::Connect {
                revision: 2,
                transport: 5
            },
            &[]
        ),
        Err("stale")
    );
}

#[test]
fn never_follow_a_disconnected_replaced_or_reassigned_device() {
    for devices in [
        String::from(EMPTY),
        ONE.replace('5', "6"),
        ONE.replace("private", "changed"),
        ONE.replace(" device ", " offline "),
        ONE.replace(" device ", " unauthorized "),
    ] {
        let mut state = free();
        assert_eq!(
            run(&mut state, connect(), &[(LIST, Ok(&devices))]),
            Err("stale")
        );
        assert_eq!(run(&mut state, connect(), &[]), Err("stale"));
    }
    let mut state = free();
    assert_eq!(
        run(
            &mut state,
            Request::Connect {
                revision: 1,
                transport: 6
            },
            &[]
        ),
        Err("stale")
    );
    run(
        &mut state,
        Request::List {},
        &[(LIST, Ok(ONE)), (ROUTES, Ok(FREE))],
    )
    .unwrap();
    assert_eq!(run(&mut state, connect(), &[]), Err("stale"));
}

#[test]
fn malformed_and_failed_reads_do_not_enable_binding() {
    for output in [
        Ok("no adb"),
        Ok("List of devices attached\nx device transport_id:2\ny device transport_id:2"),
        Err("unavailable"),
        Err("timeout"),
    ] {
        let mut state = free();
        assert!(run(&mut state, Request::List {}, &[(LIST, output)]).is_err());
        assert_eq!(run(&mut state, connect(), &[]), Err("stale"));
    }
    for (routes, status) in [
        (Ok(READY), "ready"),
        (Ok(TAKEN), "conflict"),
        (Ok("tcp:45123 localabstract:custom"), "conflict"),
        (
            Ok("tcp:45123 tcp:45123\nhost tcp:45123 tcp:4242"),
            "unavailable",
        ),
        (Ok("error: disconnected"), "unavailable"),
        (Ok("host-7"), "unavailable"),
        (Err("timeout"), "unavailable"),
        (Err("unavailable"), "unavailable"),
    ] {
        let list = run(&mut free(), connect(), &[(LIST, Ok(ONE)), (ROUTES, routes)]).unwrap();
        assert_eq!(list["devices"][0]["status"], status);
    }
}

#[test]
fn a_racing_bind_and_partial_failures_always_report_the_observed_mapping() {
    for (bind, routes, status) in [
        (Err("unavailable"), Ok(TAKEN), "conflict"),
        (Err("timeout"), Ok(READY), "ready"),
        (Err("unavailable"), Ok(FREE), "unverified"),
        (Ok(""), Err("timeout"), "unverified"),
        (Ok(""), Ok(FREE), "unverified"),
    ] {
        let mut state = free();
        let list = run(
            &mut state,
            connect(),
            &[
                (LIST, Ok(ONE)),
                (ROUTES, Ok(FREE)),
                (BIND, bind),
                (ROUTES, routes),
            ],
        )
        .unwrap();
        assert_eq!(list["devices"][0]["status"], status);
        let fresh = run(
            &mut state,
            Request::List {},
            &[(LIST, Ok(ONE)), (ROUTES, Ok(READY))],
        )
        .unwrap();
        assert_eq!(fresh["devices"][0]["status"], "ready");
    }
}

#[test]
fn busy_and_expired_commands_do_not_start_adb() {
    let client = Android::new(PORT, true);
    let _guard = client.sessions.lock().unwrap();
    assert_eq!(client.run(Request::List {}), Err("busy"));
    assert_eq!(
        adb::call(Path::new("not-an-executable"), Instant::now(), LIST),
        Err("timeout")
    );
}

#[test]
fn smoke_mode_preserves_the_port_without_starting_adb() {
    let client = Android::new(PORT, true);
    client.run(Request::List {}).unwrap();
    client
        .run(Request::Connect {
            revision: 1,
            transport: 8,
        })
        .unwrap();
    assert_eq!(
        client.run(Request::List {}).unwrap()["devices"][0]["status"],
        "ready"
    );
}

#[cfg(unix)]
#[test]
fn cli_ignores_stderr_and_bounds_wait_time_and_stdout() {
    use std::os::unix::fs::PermissionsExt;
    let dir = tempfile::tempdir().unwrap();
    let adb = dir.path().join("fake platform tools");
    std::fs::write(
        &adb,
        r#"#!/bin/sh
echo "diagnostic" >&2
case "$1" in
    devices) echo "List of devices attached" ;;
    fail) exit 2 ;;
    large) exec /bin/dd if=/dev/zero bs=1024 count="$2" ;;
    timeout) exec /bin/sleep 3 ;;
esac
"#,
    )
    .unwrap();
    std::fs::set_permissions(&adb, std::fs::Permissions::from_mode(0o700)).unwrap();
    let call = |args: &[&str]| adb::call(&adb, Instant::now() + Duration::from_secs(2), args);
    assert_eq!(call(LIST).unwrap(), "List of devices attached\n");
    assert_eq!(call(&["fail"]), Err("unavailable"));
    assert_eq!(call(&["large", "128"]).unwrap().len(), 128 * 1024);
    assert_eq!(call(&["large", "257"]), Err("unavailable"));
    let start = Instant::now();
    assert_eq!(
        adb::call(&adb, start + Duration::from_millis(100), &["timeout"]),
        Err("timeout")
    );
    assert!(start.elapsed() < Duration::from_secs(2));
    std::fs::remove_file(&adb).unwrap();
    assert_eq!(call(LIST), Err("unavailable"));
}
