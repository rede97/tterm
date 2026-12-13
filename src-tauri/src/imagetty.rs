//! Image TTY emitter (debug builds only).
//!
//! Writes SIXEL / iTerm IIP / Kitty TGP sequences to stdout of a REAL child
//! process, so the bytes travel the production path: tterm.exe --image-tty ->
//! conpty.dll -> OpenConsole.exe -> output pipe -> relay -> xterm.js.
//! Nothing here feeds the frontend directly.
//!
//! No new dependencies: PNG uses stored (uncompressed) deflate blocks, and
//! base64 is hand-rolled, so the emitter works on any target.

/// A test image: `w` x `h` RGBA with a diagonal gradient plus a border, so a
/// wrong scale / offset / clipping is visible by eye.
pub(crate) fn test_image(w: u32, h: u32, hue: u32) -> Vec<u8> {
    let mut px = Vec::with_capacity((w * h * 4) as usize);
    for y in 0..h {
        for x in 0..w {
            let border = x < 2 || y < 2 || x >= w - 2 || y >= h - 2;
            let (r, g, b) = if border {
                (255, 255, 255)
            } else {
                let t = (x * 255 / w.max(1)) as u32;
                let u = (y * 255 / h.max(1)) as u32;
                match hue % 3 {
                    0 => (t, u, 255 - t),
                    1 => (255 - t, t, u),
                    _ => (u, 255 - u, t),
                }
            };
            px.extend_from_slice(&[r as u8, g as u8, b as u8, 255]);
        }
    }
    px
}

const B64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/// Standard RFC 4648 base64 with padding.
pub(crate) fn base64(data: &[u8]) -> String {
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    for chunk in data.chunks(3) {
        let b = [
            chunk[0],
            *chunk.get(1).unwrap_or(&0),
            *chunk.get(2).unwrap_or(&0),
        ];
        let n = (b[0] as u32) << 16 | (b[1] as u32) << 8 | b[2] as u32;
        out.push(B64[(n >> 18) as usize & 63] as char);
        out.push(B64[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 {
            B64[(n >> 6) as usize & 63] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            B64[n as usize & 63] as char
        } else {
            '='
        });
    }
    out
}

fn crc32(data: &[u8]) -> u32 {
    let mut crc = 0xFFFF_FFFFu32;
    for &byte in data {
        crc ^= byte as u32;
        for _ in 0..8 {
            crc = if crc & 1 != 0 {
                (crc >> 1) ^ 0xEDB8_8320
            } else {
                crc >> 1
            };
        }
    }
    !crc
}

fn adler32(data: &[u8]) -> u32 {
    let (mut a, mut b) = (1u32, 0u32);
    for &byte in data {
        a = (a + byte as u32) % 65521;
        b = (b + a) % 65521;
    }
    b << 16 | a
}

fn png_chunk(out: &mut Vec<u8>, kind: &[u8; 4], body: &[u8]) {
    out.extend_from_slice(&(body.len() as u32).to_be_bytes());
    let mut crc_input = Vec::with_capacity(4 + body.len());
    crc_input.extend_from_slice(kind);
    crc_input.extend_from_slice(body);
    out.extend_from_slice(&crc_input);
    out.extend_from_slice(&crc32(&crc_input).to_be_bytes());
}

/// Minimal PNG encoder: 8-bit RGBA, stored deflate blocks (no compression).
/// Small test images only — size is ~raw pixels, not an efficiency concern.
pub(crate) fn encode_png(w: u32, h: u32, rgba: &[u8]) -> Vec<u8> {
    assert_eq!(rgba.len(), (w * h * 4) as usize, "rgba size mismatch");

    let mut raw = Vec::with_capacity(rgba.len() + h as usize);
    for row in rgba.chunks(w as usize * 4) {
        raw.push(0); // filter type 0 (None)
        raw.extend_from_slice(row);
    }

    // zlib stream: header + stored blocks + adler32.
    let mut z = vec![0x78, 0x01];
    let mut chunks = raw.chunks(65535).peekable();
    if chunks.peek().is_none() {
        z.extend_from_slice(&[0x01, 0x00, 0x00, 0xFF, 0xFF]);
    }
    while let Some(block) = chunks.next() {
        let last = chunks.peek().is_none();
        z.push(if last { 1 } else { 0 });
        z.extend_from_slice(&(block.len() as u16).to_le_bytes());
        z.extend_from_slice(&(!(block.len() as u16)).to_le_bytes());
        z.extend_from_slice(block);
    }
    z.extend_from_slice(&adler32(&raw).to_be_bytes());

    let mut png = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend_from_slice(&w.to_be_bytes());
    ihdr.extend_from_slice(&h.to_be_bytes());
    ihdr.extend_from_slice(&[8, 6, 0, 0, 0]); // 8-bit, RGBA, deflate, no interlace
    png_chunk(&mut png, b"IHDR", &ihdr);
    png_chunk(&mut png, b"IDAT", &z);
    png_chunk(&mut png, b"IEND", &[]);
    png
}

/// SIXEL for a palettized image: one color register per 6-pixel band.
pub(crate) fn encode_sixel(w: u32, h: u32, rgba: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    out.extend_from_slice(b"\x1bPq");
    // Registers 0..2 map the test image's three channels; emit real RGB defs.
    let pixel = |x: u32, y: u32| -> [u8; 3] {
        let i = ((y * w + x) * 4) as usize;
        // Quantize to 3 bits per channel so the palette stays bounded (the
        // gradient test image would otherwise need one register per pixel).
        [rgba[i] & 0xE0, rgba[i + 1] & 0xE0, rgba[i + 2] & 0xE0]
    };
    // Build a small palette from the image's distinct colors (test images use few).
    let mut palette: Vec<[u8; 3]> = Vec::new();
    for y in 0..h {
        for x in 0..w {
            let c = pixel(x, y);
            if !palette.contains(&c) && palette.len() < 255 {
                palette.push(c);
            }
        }
    }
    for (i, c) in palette.iter().enumerate() {
        out.extend_from_slice(
            format!(
                "#{};2;{};{};{}",
                i,
                c[0] as u32 * 100 / 255,
                c[1] as u32 * 100 / 255,
                c[2] as u32 * 100 / 255
            )
            .as_bytes(),
        );
    }
    // One pass per color so overlapping bands composite without per-pixel state.
    let mut bands = Vec::new();
    let mut y = 0;
    while y < h {
        let band_h = (h - y).min(6);
        for (i, c) in palette.iter().enumerate() {
            let mut run = String::new();
            let mut any = false;
            for x in 0..w {
                let mut bits = 0u8;
                for dy in 0..band_h {
                    if pixel(x, y + dy) == *c {
                        bits |= 1 << dy;
                    }
                }
                if bits != 0 {
                    any = true;
                }
                run.push((0x3F + bits) as char);
            }
            if any {
                bands.push((y, format!("#{}{}", i, run)));
            }
        }
        y += 6;
    }
    // Emit band-by-band (grouped by band start so lines advance correctly).
    let mut current = 0u32;
    for (band_y, data) in &bands {
        while current < *band_y {
            out.push(b'-');
            current += 6;
        }
        out.extend_from_slice(data.as_bytes());
        out.push(b'$');
    }
    out.extend_from_slice(b"\x1b\\");
    out
}

/// iTerm IIP: `OSC 1337 ; File=inline=1;size=<n> : <base64> BEL`.
/// `size` must be the UNENCODED byte count.
pub(crate) fn iip_sequence(png: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(png.len() * 4 / 3 + 64);
    out.extend_from_slice(b"\x1b]1337;File=inline=1;size=");
    out.extend_from_slice(png.len().to_string().as_bytes());
    out.push(b':');
    out.extend_from_slice(base64(png).as_bytes());
    out.push(0x07);
    out
}

/// Kitty TGP: `APC G a=T,f=100,i=<id>,q=2 ; <base64> ST`.
/// `f=100` is PNG; `q=2` silences OK and error responses.
pub(crate) fn kitty_sequence(png: &[u8], id: u32) -> Vec<u8> {
    let mut out = Vec::with_capacity(png.len() * 4 / 3 + 64);
    out.extend_from_slice(format!("\x1b_Ga=T,f=100,i={id},q=2;").as_bytes());
    out.extend_from_slice(base64(png).as_bytes());
    out.extend_from_slice(b"\x1b\\");
    out
}

/// Bold section header, so each protocol's output is identifiable on screen.
fn section(out: &mut impl std::io::Write, title: &str) {
    let _ = out.write_all(format!("\r\n\x1b[1m== {title} ==\x1b[0m\r\n").as_bytes());
}

/// Write every image sequence to stdout, then block until stdin closes.
///
/// Runs as a REAL child process attached to the ConPTY, so the bytes take the
/// production path (conpty.dll -> OpenConsole.exe -> pipe -> relay -> xterm).
pub fn run_image_tty() -> ! {
    use std::io::{Read, Write};

    let mut out = std::io::stdout();

    // 1. SIXEL — smallest image, exercises the DCS path.
    section(&mut out, "SIXEL");
    let small = test_image(64, 48, 0);
    let _ = out.write_all(&encode_sixel(64, 48, &small));
    let _ = out.write_all(b"\r\n");

    // 2. iTerm IIP — PNG at natural size.
    section(&mut out, "iTerm IIP");
    let mid = test_image(192, 96, 1);
    let _ = out.write_all(&iip_sequence(&encode_png(192, 96, &mid)));
    let _ = out.write_all(b"\r\n");

    // 3. Kitty TGP — PNG, same pixels as IIP to compare rendering paths.
    section(&mut out, "Kitty TGP");
    let _ = out.write_all(&kitty_sequence(
        &encode_png(192, 96, &test_image(192, 96, 2)),
        1,
    ));
    let _ = out.write_all(b"\r\n");

    let _ = out.flush();
    eprintln!("image tty: all sequences written");

    // Hold the session open so the images stay on screen; exit on EOF or 'q'.
    let mut buf = [0u8; 1];
    loop {
        match std::io::stdin().read(&mut buf) {
            Ok(0) | Err(_) => break,
            Ok(_) if buf[0] == b'q' => break,
            Ok(_) => {}
        }
    }
    std::process::exit(0);
}
