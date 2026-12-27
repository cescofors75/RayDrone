//! Browser interpolation, LCG stream, gain curve and DC filter.
//! These reproduce the published Grainray B signal, independently of the DAW.
use crate::clampf;
const TWO_PI: f32 = 6.283_185_5;

#[inline]
fn absf(value: f32) -> f32 {
    if value < 0.0 {
        -value
    } else {
        value
    }
}

#[inline]
pub fn sqrtf(value: f32) -> f32 {
    if !value.is_finite() || value <= 0.0 {
        return 0.0;
    }

    // Normalize subnormals before constructing an exponent-based estimate.
    let tiny = value < f32::MIN_POSITIVE;
    let x = if tiny { value * 16_777_216.0 } else { value };
    let mut estimate = f32::from_bits((x.to_bits() >> 1) + 0x1fc0_0000);
    for _ in 0..4 {
        estimate = 0.5 * (estimate + x / estimate);
    }
    if tiny {
        estimate / 4096.0
    } else {
        estimate
    }
}

#[inline]
pub fn soft(value: f32) -> f32 {
    if !value.is_finite() {
        return 0.0;
    }
    0.7 * value / (1.0 + absf(value))
}

#[inline]
pub fn tri_inv(value: f32) -> f32 {
    let unit = clampf(value, 0.0, 1.0);
    if unit < 0.5 {
        sqrtf(2.0 * unit) - 1.0
    } else {
        1.0 - sqrtf(2.0 * (1.0 - unit))
    }
}

#[inline]
pub fn rng01(state: &mut u32) -> f32 {
    *state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
    (*state as f32) * (1.0 / 4_294_967_296.0)
}

#[inline]
pub fn sample_at(sample: &[f32], position: f32) -> f32 {
    sample_at_f64(sample, position as f64)
}

/// Split the cursor before converting to the f32 DSP domain.
#[inline]
pub fn sample_at_f64(sample: &[f32], position: f64) -> f32 {
    if sample.len() < 4 || !position.is_finite() {
        return 0.0;
    }

    let maximum_position = (sample.len() - 2) as f64;
    let bounded_position = position.clamp(0.0, maximum_position);
    let base = bounded_position as usize;
    let fraction = (bounded_position - base as f64) as f32;
    let previous = sample[base.saturating_sub(1)];
    let current = sample[base];
    let next = sample[(base + 1).min(sample.len() - 1)];
    let following = sample[(base + 2).min(sample.len() - 1)];
    let a = -0.5 * previous + 1.5 * current - 1.5 * next + 0.5 * following;
    let b = previous - 2.5 * current + 2.0 * next - 0.5 * following;
    let c = -0.5 * previous + 0.5 * next;
    ((a * fraction + b) * fraction + c) * fraction + current
}

#[inline]
pub fn win_at(window: &[f32], phase: f32) -> f32 {
    if window.len() < 2 || !phase.is_finite() {
        return 0.0;
    }

    let position = clampf(phase, 0.0, 1.0) * (window.len() - 1) as f32;
    let index = position as usize;
    let fraction = position - index as f32;
    let next = (index + 1).min(window.len() - 1);
    window[index] + (window[next] - window[index]) * fraction
}

pub struct DcBlocker {
    previous_left: f32,
    previous_right: f32,
    output_left: f32,
    output_right: f32,
    coefficient: f32,
}

impl DcBlocker {
    pub const fn new() -> Self {
        Self {
            previous_left: 0.0,
            previous_right: 0.0,
            output_left: 0.0,
            output_right: 0.0,
            coefficient: 0.998_5,
        }
    }

    pub fn reset(&mut self) {
        self.previous_left = 0.0;
        self.previous_right = 0.0;
        self.output_left = 0.0;
        self.output_right = 0.0;
    }

    pub fn set_sample_rate(&mut self, sample_rate: f32) {
        let rate = if sample_rate.is_finite() && sample_rate > 1.0 {
            sample_rate
        } else {
            44_100.0
        };
        self.coefficient = clampf(1.0 - TWO_PI * 10.0 / rate, 0.9, 0.999_9);
    }

    #[inline]
    pub fn process(&mut self, left: f32, right: f32) -> (f32, f32) {
        self.output_left = left - self.previous_left + self.coefficient * self.output_left;
        self.output_right = right - self.previous_right + self.coefficient * self.output_right;
        self.previous_left = left;
        self.previous_right = right;
        (self.output_left, self.output_right)
    }
}
