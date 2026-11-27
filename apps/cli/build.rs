//! Embeds a Windows VERSIONINFO resource and the application icon in `spd.exe`.
//!
//! Code signing (SignPath) requires every signed binary to carry product name and version
//! metadata that matches the desktop app (Tauri sets it from `tauri.conf.json`). Binaries without
//! metadata are also more likely to be flagged by antivirus heuristics.

fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rerun-if-changed=../desktop/src-tauri/icons/icon.ico");
    // `cfg(windows)` is the host running this script (winresource needs the Windows SDK);
    // CARGO_CFG_TARGET_OS is the platform the binary is built for.
    #[cfg(windows)]
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        embed_version_info();
    }
}

#[cfg(windows)]
fn embed_version_info() {
    let version = std::env::var("CARGO_PKG_VERSION").unwrap_or_default();
    let mut res = winresource::WindowsResource::new();
    res.set("ProductName", "SecurityPassDetector")
        .set(
            "FileDescription",
            "SecurityPassDetector command line interface",
        )
        .set("CompanyName", "Erik van de Blaak")
        .set(
            "LegalCopyright",
            "\u{a9} 2026 Erik van de Blaak \u{2014} Apache-2.0",
        )
        .set("OriginalFilename", "spd.exe")
        .set("InternalName", "spd")
        .set("ProductVersion", &version)
        .set("FileVersion", &version)
        .set_icon("../desktop/src-tauri/icons/icon.ico");
    if let Err(e) = res.compile() {
        panic!("embedding the Windows version resource failed: {e}");
    }
}
