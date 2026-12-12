# RayDrone plugin distribution

The project's own source files are available under the MIT license (LICENSE).
The standard build enables nih-plug's VST3 feature. Both plugin formats contain
the same library, including vst3-sys. Distribute this combined build under
GPL-3.0-or-later with the enclosed COPYING and corresponding source.

* [nih-plug, pinned source](https://github.com/robbert-vdh/nih-plug/tree/f36931f7af4646065488a9845d8f8c2f95252c23)
* [vst3-sys, GPL-3.0-or-later notice](https://github.com/robbert-vdh/vst3-sys/blob/b3ff4d775940f5b476b9d1cca02a90e07e1922a2/license.md)

SOURCE.txt identifies the exact RayDrone source and build workflow. Cargo.lock
records the dependencies. Keep these files together when sharing a build.
The plugin is provided without warranty. See the included license texts.
