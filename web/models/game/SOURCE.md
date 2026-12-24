# GAME ONNX models (INT8 DQ quantized)

- Upstream: [openvpi/GAME](https://github.com/openvpi/GAME) (MIT; `../../licenses/GAME-LICENSE.txt`), v1.0.3 small ONNX via `bdsqlsz/GAME-1.0-small-ONNX`.
- Quantized derivative: [NewComer00/GAME-quant](https://huggingface.co/NewComer00/GAME-quant) → `models/int8_dq/` (INT8 per-output-channel `DequantizeLinear` for MatMul/Conv weights; input/output projections, spectrogram projection and time embedding kept FP32; `config.json` unchanged from upstream).
- Size: ONNX total **14,852,628 B / 14.85 MB** (upstream FP32 50,823,359 B / 50.82 MB, 70.8% smaller).
- Hosting: `config.json` stays in this repository; ONNX files are **not hosted here** and are fetched at runtime from `NewComer00/GAME-quant` `models/int8_dq/` via `huggingface.co` or `hf-mirror.com`, SHA-256 verified and cached.

SHA-256 (quantized):

- `encoder.onnx` (3,201,493 B): `80a1cf5b452037e24a849794041abea7765365d28ca2d0994b2321c3c5034d43`
- `segmenter.onnx` (6,117,776 B): `70df472b9069c89737956fee760261582366476ccea95900311332c0d7e08b21`
- `estimator.onnx` (5,533,359 B): `e8d4c78156db753f454024228947afcf478608d26317362de42daef9a8f44634`
- `config.json` (198 B): `60dfe7e7b57db29475604eeea9b2abf5f8cd2a49326f1f4bc0e1c14ed151a55e`

Upstream FP32 hashes (provenance): `encoder` 10,784,552 B `6b244c0c63adef2e02ba4cfff1d5ea7865ab028eb7331d71f7703421f1200f86`; `segmenter` 20,800,296 B `9086665fe8a943cb479292273b8224b0e5af5717311dc93c6e53a47bf58edab7`; `estimator` 19,238,511 B `bde3dabf9241795ff7487a0cd70d638eed4280b52c3cb73b8fba973bfb4b7e69`.

Benchmark details: [NewComer00/GAME-quant](https://huggingface.co/NewComer00/GAME-quant) (8-clip set: 117/117 notes, 8/8 same note count, boundary-event F1 1.0 at ±30 ms, matched pitch max 4.85 cents).
