//! Stable priority per candidate without consuming random numbers.
pub const TOP: usize = 36;
pub const HOP: usize = 512;
pub const GRID: usize = 256;
pub const FADE_SECONDS: f32 = 0.012;
pub const INERTIA: f32 = 0.25;

#[inline]
pub fn score(id: u32, rms: f32, envelope: f32, local: f32, selected: bool, inertia: f32) -> f32 {
    let key = id.wrapping_mul(0x85eb_ca6b);
    let key = (key ^ (key >> 16)).wrapping_mul(0xc2b2_ae35);
    let priority = (key >> 8) as f32 / 16_777_216.0;
    rms * 0.40 + envelope * 0.12 + priority * 0.60
        + (1.0 / (1.0 + local)) * 0.05
        + if selected { inertia * 0.25 } else { 0.0 }
}
