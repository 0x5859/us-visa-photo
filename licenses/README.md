# Third-party components

The built page (`dist/us-visa-photo.html`) and this repository include:

| Component | Where | License |
|---|---|---|
| MediaPipe Tasks Vision 0.10.35 (JavaScript bundle and WebAssembly), © Google LLC | embedded in the built page | Apache License 2.0, [Apache-2.0.txt](Apache-2.0.txt) |
| MediaPipe Face Landmarker model (`face_landmarker.task`), © Google LLC | `vendor/models/`, embedded in the built page | Apache License 2.0, [Apache-2.0.txt](Apache-2.0.txt) |
| MediaPipe Selfie Segmenter model (`selfie_segmenter.tflite`), © Google LLC | `vendor/models/`, embedded in the built page | Apache License 2.0, [Apache-2.0.txt](Apache-2.0.txt) |
| Inter typeface (latin subset, variable), © The Inter Project Authors | embedded in the built page | SIL Open Font License 1.1, [OFL-1.1-Inter.txt](OFL-1.1-Inter.txt) |
| JetBrains Mono typeface (latin subset, variable), © The JetBrains Mono Project Authors | embedded in the built page | SIL Open Font License 1.1, [OFL-1.1-JetBrainsMono.txt](OFL-1.1-JetBrainsMono.txt) |

The models and MediaPipe files are unmodified. Sources: `@mediapipe/tasks-vision` on npm, `storage.googleapis.com/mediapipe-models`, `@fontsource-variable/inter` and `@fontsource-variable/jetbrains-mono` on npm.
