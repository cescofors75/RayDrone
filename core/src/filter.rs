
use crate::{clampf, exp2f};

// Topology-preserving state-variable lowpass. Its integrator states remain
// well behaved as cutoff moves; Q, Hz and octave depth are physical units.
pub struct Filter {
    enabled: bool,
    sample_rate: f32,
    cutoff: f32,
    resonance: f32,
    lfo_rate: f32,
    lfo_depth: f32,
    lfo_phase: f32,
    state: [[f32; 2]; 2],
    a1: f32,
    a2: f32,
    a3: f32,
    k: f32,
    dirty: bool,
    coefficient_tick: u32,
}
impl Filter {
    pub const fn new() -> Self {
        Self {
            enabled: true,
            sample_rate: 44100.0,
            cutoff: 44100.0,
            resonance: 0.0,
            lfo_rate: 0.0,
            lfo_depth: 0.0,
            lfo_phase: 0.0,
            state: [[0.0; 2]; 2],
            a1: 1.0,
            a2: 0.0,
            a3: 0.0,
            k: 1.4142135,
            dirty: true,
            coefficient_tick: 0,
        }
    }
    pub fn set_enabled(&mut self, enabled: bool) { self.enabled = enabled; }
    pub fn reset(&mut self) {
        self.state = [[0.0; 2]; 2];
        self.lfo_phase = 0.0;
        self.dirty = true;
        self.coefficient_tick = 0;
    }
    pub fn set_sample_rate(&mut self, sr: f32) {
        self.sample_rate = if sr.is_finite() {
            sr.max(8000.0).min(384000.0)
        } else {
            44100.0
        };
        self.dirty = true;
    }
    pub fn set(&mut self, cutoff: f32, res: f32) {
        let cutoff = clampf(cutoff, 10.0, self.sample_rate * 0.5);
        let res = clampf(res, 0.0, 1.0);
        self.dirty |= cutoff != self.cutoff || res != self.resonance;
        self.cutoff = cutoff;
        self.resonance = res;
    }
    pub fn set_lfo(&mut self, rate: f32, depth: f32) {
        self.lfo_rate = clampf(rate, 0.0, 100.0);
        self.lfo_depth = clampf(depth, 0.0, 12.0);
        self.dirty = true;
    }
    pub fn effective_cutoff(&self) -> f32 {
        let triangle = 1.0 - (2.0 * self.lfo_phase - 1.0).abs();
        // Shift the sweep down when the upper half would exceed Nyquist.
        // Clipping the triangle instead leaves part of each cycle fully open.
        let center = self.cutoff.min(self.sample_rate * 0.49 / exp2f(self.lfo_depth));
        clampf(
            center * exp2f((triangle * 2.0 - 1.0) * self.lfo_depth),
            10.0,
            self.sample_rate * 0.49,
        )
    }
    fn coefficients(&mut self) {
        let x = core::f32::consts::PI * self.effective_cutoff() / self.sample_rate;
        let x2 = x * x;
        // sin/cos Taylor on [0, 0.49*pi], used at control rate, not libm.
        let sin = x
            * (1.0
                + x2 * (-1.0 / 6.0
                    + x2 * (1.0 / 120.0
                        + x2 * (-1.0 / 5040.0 + x2 * (1.0 / 362880.0 - x2 / 39916800.0)))));
        let cos = 1.0
            + x2 * (-1.0 / 2.0
                + x2 * (1.0 / 24.0
                    + x2 * (-1.0 / 720.0
                        + x2 * (1.0 / 40320.0 + x2 * (-1.0 / 3628800.0 + x2 / 479001600.0)))));
        let g = sin / cos;
        let q = 0.70710677 + self.resonance * 11.292893;
        self.k = 1.0 / q;
        self.a1 = 1.0 / (1.0 + g * (g + self.k));
        self.a2 = g * self.a1;
        self.a3 = g * self.a2;
        self.dirty = false;
    }
    #[inline]
    pub fn process(&mut self, left: f32, right: f32) -> (f32, f32) {
        if !self.enabled || self.cutoff >= self.sample_rate * 0.49 && self.lfo_depth == 0.0 {
            self.state = [[0.0; 2]; 2];
            return (left, right);
        }
        if self.dirty || (self.lfo_depth > 0.0 && self.coefficient_tick == 0) {
            self.coefficients();
        }
        self.coefficient_tick = (self.coefficient_tick + 1) % 16;
        self.lfo_phase += self.lfo_rate / self.sample_rate;
        if self.lfo_phase >= 1.0 {
            self.lfo_phase -= 1.0;
        }
        let mut out = [0.0; 2];
        for (ch, input) in [left, right].iter().enumerate() {
            let v3 = input - self.state[ch][1];
            let v1 = self.a1 * self.state[ch][0] + self.a2 * v3;
            let v2 = self.state[ch][1] + self.a2 * self.state[ch][0] + self.a3 * v3;
            self.state[ch][0] = 2.0 * v1 - self.state[ch][0];
            self.state[ch][1] = 2.0 * v2 - self.state[ch][1];
            if v2.is_finite() {
                out[ch] = v2;
            } else {
                self.state[ch] = [0.0; 2];
            }
        }
        (out[0], out[1])
    }
}
impl Default for Filter {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::f32::consts::PI;

    // Crude single-bin energy of the filter's response to a sine at `freq`.
    fn response(filter: &mut Filter, freq: f32, sr: f32) -> f32 {
        // settle, then measure RMS over a window
        for i in 0..2000 {
            let x = (2.0 * PI * freq * i as f32 / sr).sin();
            filter.process(x, x);
        }
        let mut s = 0.0f32;
        let n = 4000;
        for i in 0..n {
            let x = (2.0 * PI * freq * i as f32 / sr).sin();
            let (y, _) = filter.process(x, x);
            s += y * y;
        }
        (s / n as f32).sqrt()
    }

    #[test]
    fn lowpass_attenuates_highs_more_than_lows() {
        let sr = 44100.0;
        let mut lo = Filter::new();
        lo.set_sample_rate(sr);
        lo.set(500.0, 0.1);
        let mut hi = Filter::new();
        hi.set_sample_rate(sr);
        hi.set(500.0, 0.1);
        let low = response(&mut lo, 200.0, sr); // below cutoff → mostly passes
        let high = response(&mut hi, 5000.0, sr); // well above → attenuated
        assert!(low > 0.5, "passband too quiet: {low}");
        assert!(high < 0.1, "stopband not attenuated: {high}");
        assert!(low > high * 5.0, "low {low} not >> high {high}");
    }

    #[test]
    fn resonance_lifts_the_corner() {
        let sr = 44100.0;
        let cut = 1000.0;
        let mut flat = Filter::new();
        flat.set_sample_rate(sr);
        flat.set(cut, 0.0);
        let mut reso = Filter::new();
        reso.set_sample_rate(sr);
        reso.set(cut, 0.9);
        // Near the corner, high resonance should boost vs. no resonance.
        let a = response(&mut flat, cut, sr);
        let b = response(&mut reso, cut, sr);
        assert!(b > a, "resonance did not lift the corner: flat {a} vs reso {b}");
    }

    #[test]
    fn disabled_is_passthrough() {
        let mut f = Filter::new(); // enabled defaults false
        assert_eq!(f.process(0.7, -0.3), (0.7, -0.3));
    }

    #[test]
    fn disabling_lfo_restores_open_filter_bypass() {
        let sr = 44100.0;
        let mut filter = Filter::new();
        filter.set_sample_rate(sr);
        filter.set(sr * 0.5, 0.0);
        filter.set_lfo(2.0, 4.0);
        assert_ne!(filter.process(0.7, -0.3), (0.7, -0.3));
        filter.set_lfo(0.0, 0.0);
        assert_eq!(filter.process(0.7, -0.3), (0.7, -0.3));
    }

    #[test]
    fn lfo_sweeps_even_with_cutoff_left_fully_open() {
        // Regression: with the manual cutoff at the ceiling (as when the UI's
        // "Cutoff" control is left at its default, fully-open position), the
        // LFO used to have no headroom to sweep into and `depth` was
        // inaudible — this compares an 8 kHz tone's RMS with the LFO off vs.
        // on and requires a real, audible drop, not just "some" numeric change.
        let sr = 44100.0;
        let freq = 8000.0;

        let mut no_lfo = Filter::new();
        no_lfo.set_sample_rate(sr);
        no_lfo.set(sr * 0.45, 0.0); // cutoff at the absolute ceiling: "fully open"
        let flat = response(&mut no_lfo, freq, sr);

        let mut with_lfo = Filter::new();
        with_lfo.set_sample_rate(sr);
        with_lfo.set(sr * 0.45, 0.0); // same "fully open" cutoff
        with_lfo.set_lfo(2.0, 4.0); // 2 Hz sweep, 4-octave depth
        let swept = response(&mut with_lfo, freq, sr);

        assert!(
            swept < flat * 0.7,
            "LFO depth had no real headroom to sweep into: flat {flat} vs swept {swept}"
        );
    }

    #[test]
    fn pow2_is_close() {
        for &x in &[0.0f32, 0.5, 1.0, 2.3, 4.0, 6.0] {
            let approx = exp2f(x);
            let exact = 2.0f32.powf(x);
            assert!((approx - exact).abs() / exact < 5e-3, "pow2({x})={approx} vs {exact}");
        }
    }
}
