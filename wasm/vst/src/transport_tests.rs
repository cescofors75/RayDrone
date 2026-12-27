use super::*;
use std::collections::VecDeque;

struct Context {
    events: VecDeque<NoteEvent<()>>,
}
impl ProcessContext<RayDrone> for Context {
    fn plugin_api(&self) -> PluginApi {
        PluginApi::Vst3
    }
    fn execute_background(&self, _: ()) {}
    fn execute_gui(&self, _: ()) {}
    fn transport(&self) -> &Transport {
        panic!("this processor does not read transport")
    }
    fn next_event(&mut self) -> Option<NoteEvent<()>> {
        self.events.pop_front()
    }
    fn send_event(&mut self, _: NoteEvent<()>) {}
    fn set_latency_samples(&self, _: u32) {}
    fn set_current_voice_capacity(&self, _: u32) {}
}
fn process(plugin: &mut RayDrone, events: Vec<NoteEvent<()>>) -> [f32; 8] {
    let mut l = [0.25; 8];
    let mut r = [-0.25; 8];
    let mut buffer = Buffer::default();
    // These slices outlive the callback and both have the declared length.
    unsafe {
        buffer.set_slices(8, |channels| {
            channels.push(&mut l);
            channels.push(&mut r);
        });
    }
    let mut aux = AuxiliaryBuffers {
        inputs: &mut [],
        outputs: &mut [],
    };
    let mut context = Context {
        events: events.into(),
    };
    plugin.process(&mut buffer, &mut aux, &mut context);
    assert!(context.events.is_empty());
    l
}
fn bypass(plugin: &mut RayDrone, on: bool) {
    Arc::get_mut(&mut plugin.params).unwrap().bypass = BoolParam::new("Bypass", on);
}
fn note_on(note: u8) -> NoteEvent<()> {
    NoteEvent::NoteOn {
        timing: 0,
        voice_id: None,
        channel: 0,
        note,
        velocity: 1.0,
    }
}
fn note_off(note: u8) -> NoteEvent<()> {
    NoteEvent::NoteOff {
        timing: 4,
        voice_id: None,
        channel: 0,
        note,
        velocity: 0.0,
    }
}

#[test]
fn bypass_preserves_audio_but_consumes_note_off() {
    let mut plugin = RayDrone::default();
    process(&mut plugin, vec![note_on(60)]);
    assert_ne!(plugin.midi_held[60], 0);
    bypass(&mut plugin, true);
    assert_eq!(process(&mut plugin, vec![note_off(60)]), [0.25; 8]);
    bypass(&mut plugin, false);
    process(&mut plugin, vec![]);
    assert_eq!(plugin.midi_held[60], 0);
}
#[test]
fn bypass_consumes_all_events_including_choke_and_invalid_note() {
    let mut plugin = RayDrone::default();
    bypass(&mut plugin, true);
    process(
        &mut plugin,
        vec![
            note_on(60),
            note_on(64),
            note_on(255),
            NoteEvent::Choke {
                timing: 2,
                voice_id: None,
                channel: 0,
                note: 60,
            },
            note_off(64),
        ],
    );
    assert!(plugin.midi_held.iter().all(|&mask| mask == 0));
}
#[test]
fn host_reset_clears_midi_mask_before_next_block() {
    let mut plugin = RayDrone::default();
    process(&mut plugin, vec![note_on(60)]);
    plugin.reset();
    process(&mut plugin, vec![]);
    assert!(plugin.midi_held.iter().all(|&mask| mask == 0));
}

struct TestInit;
impl InitContext<RayDrone> for TestInit {
    fn plugin_api(&self) -> PluginApi {
        PluginApi::Vst3
    }
    fn execute(&self, _: ()) {}
    fn set_latency_samples(&self, _: u32) {}
    fn set_current_voice_capacity(&self, _: u32) {}
}
#[test]
fn recall_second_scene_in_same_instance() {
    let mut p = RayDrone::default();
    let config = BufferConfig {
        sample_rate: 48000.,
        min_buffer_size: None,
        max_buffer_size: 128,
        process_mode: ProcessMode::Realtime,
    };
    assert!(p.initialize(&RayDrone::AUDIO_IO_LAYOUTS[0], &config, &mut TestInit));
    p.reset();
    assert_eq!(p.sample_name.lock().unwrap().as_str(), "built-in: Pad");
    *p.pending.lock().unwrap() = Some(SceneCmd::Live(vec![0.0; 128], 48000.0));
    *p.params.sample_path.lock().unwrap() = Some("builtin:Bell".into());
    assert!(p.initialize(&RayDrone::AUDIO_IO_LAYOUTS[0], &config, &mut TestInit));
    p.reset();
    assert_eq!(p.sample_name.lock().unwrap().as_str(), "built-in: Bell");
    assert!(p.pending.lock().unwrap().is_none());
    for (name, expected) in [("live", "live input"), ("builtin:Pad", "built-in: Pad")] {
        *p.params.sample_path.lock().unwrap() = Some(name.into());
        assert!(p.initialize(&RayDrone::AUDIO_IO_LAYOUTS[0], &config, &mut TestInit));
        assert_eq!(p.sample_name.lock().unwrap().as_str(), expected);
    }
}
#[test]
fn float_wav_with_one_nonfinite_sample() {
    let path = std::env::temp_dir().join(format!("raydrone-audit-{}.wav", std::process::id()));
    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: 48000,
        bits_per_sample: 32,
        sample_format: hound::SampleFormat::Float,
    };
    let mut writer = hound::WavWriter::create(&path, spec).unwrap();
    for i in 0..96000 {
        writer
            .write_sample(if i == 28800 {
                f32::NAN
            } else {
                (i as f32 * 0.029).sin() * 0.5
            })
            .unwrap();
    }
    writer.finalize().unwrap();
    let result = load_wav(&path);
    std::fs::remove_file(path).unwrap();
    assert!(result.unwrap_err().contains("non-finite"));
}
#[test]
fn invalid_note_is_ignored_when_processing() {
    let mut plugin = RayDrone::default();
    process(&mut plugin, vec![note_on(255), note_off(255), note_on(61)]);
    assert_ne!(plugin.midi_held[61], 0);
}

#[test]
fn empty_block_does_not_drop_midi() {
    let mut plugin = RayDrone::default();
    let mut aux = AuxiliaryBuffers { inputs: &mut [], outputs: &mut [] };
    for bypassed in [false, true] {
        bypass(&mut plugin, bypassed);
        let mut context = Context { events: vec![note_on(61), note_on(62), note_off(61)].into() };
        plugin.process(&mut Buffer::default(), &mut aux, &mut context);
        assert!(context.events.is_empty());
        assert!(plugin.midi_held[61] == 0 && plugin.midi_held[62] != 0);
        plugin.reset();
    }
}

#[test]
fn zero_velocity_note_on_releases_only_its_key() {
    let mut plugin = RayDrone::default();
    let mut release = note_on(60);
    if let NoteEvent::NoteOn { velocity, .. } = &mut release {
        *velocity = 0.0;
    }
    process(&mut plugin, vec![note_on(60), note_on(72), release]);
    assert!(plugin.midi_held[60] == 0 && plugin.midi_held[72] != 0);
}

#[test]
fn same_pitch_on_different_channels_survives_note_off_choke_and_velocity_zero() {
    let mut plugin = RayDrone::default();
    let on = |channel, velocity| NoteEvent::NoteOn {
        timing: 0, voice_id: None, channel, note: 67, velocity,
    };
    for off in [
        note_off(67),
        NoteEvent::Choke { timing: 4, voice_id: None, channel: 0, note: 67 },
        on(0, 0.0),
    ] {
        process(&mut plugin, vec![on(0, 1.0), on(15, 1.0), on(16, 1.0), off]);
        assert_eq!(plugin.midi_held[67], 1 << 15);
        process(&mut plugin, vec![on(15, 0.0)]);
        assert_eq!(plugin.midi_held[67], 0);
    }
    process(&mut plugin, vec![on(15, 1.0), on(1, 1.0)]);
    plugin.reset();
    assert_eq!(plugin.midi_held[67], 0);
}
