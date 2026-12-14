/**
 * Benchmark scenarios for bench/run.mjs.
 * - fixtures are generated in the page with Mediabunny (no external files, no ffmpeg),
 *   or use `file:<name>` to reference a real file placed in bench/fixtures/.
 * - type 'convert' runs one file through either the Mediabunny Conversion API ('conversion')
 *   or the manual decode → draw → encode pipeline ('pipeline', gives per-stage timings).
 * - type 'export' renders the standard benchmark timeline (main clip + PiP + title + audio fades).
 */

export const FIXTURES = {
  // Explicit bitrates keep generated fixtures comparable across OSes: QUALITY_HIGH uses constant-QP on macOS/Windows
  // Chrome vs bitrate fallback on Linux Chrome, which made camera_1080p30 ~110 MB on Mac vs ~7 MB on Linux.
  h264_1080p30: { container: 'mp4', videoCodec: 'avc', audioCodec: 'aac', width: 1920, height: 1080, fps: 30, duration: 10, videoBitrate: 6_000_000, audioBitrate: 128_000 },
  h264_4k30: { container: 'mp4', videoCodec: 'avc', audioCodec: 'aac', width: 3840, height: 2160, fps: 30, duration: 5, videoBitrate: 16_000_000, audioBitrate: 128_000 },
  matrix_small: { container: 'mp4', videoCodec: 'avc', audioCodec: 'aac', width: 640, height: 360, fps: 30, duration: 2, videoBitrate: 1_500_000, audioBitrate: 128_000 },
  // harder, camera-like content (fine panning detail + per-frame sensor noise) and a 2 s GOP; still synthetic.
  // Real footage: put files in bench/fixtures/ and use fixture: 'file:<name>'.
  camera_1080p30: { container: 'mp4', videoCodec: 'avc', audioCodec: 'aac', width: 1920, height: 1080, fps: 30, duration: 10, content: 'camera', keyFrameInterval: 2, videoBitrate: 12_000_000, audioBitrate: 128_000 },
}

const v = (container, videoCodec, audioCodec, extra = {}) => ({ container, videoCodec, audioCodec, ...extra })

export const SCENARIOS = [
  // --- single-file conversions (Mediabunny Conversion API)
  { id: 'conv-mp4-mkv-copy', type: 'convert', fixture: 'h264_1080p30', engine: 'conversion', allowCopy: true, settings: v('mkv', 'avc', 'aac') },
  { id: 'conv-h264-vp9-webm', type: 'convert', fixture: 'h264_1080p30', engine: 'conversion', allowCopy: false, settings: v('webm', 'vp9', 'opus') },
  { id: 'conv-h264-av1-mp4', type: 'convert', fixture: 'h264_1080p30', engine: 'conversion', allowCopy: false, settings: v('mp4', 'av1', 'aac') },
  { id: 'conv-h264-hevc-mp4', type: 'convert', fixture: 'h264_1080p30', engine: 'conversion', allowCopy: false, settings: v('mp4', 'hevc', 'aac') },
  { id: 'conv-h264-h264-mp4', type: 'convert', fixture: 'h264_1080p30', engine: 'conversion', allowCopy: false, settings: v('mp4', 'avc', 'aac') },
  { id: 'conv-audio-mp3', type: 'convert', fixture: 'h264_1080p30', engine: 'conversion', allowCopy: false, settings: v('mp3', null, 'mp3', { qualityMode: 'bitrate', audioBitrate: 192000 }) },
  { id: 'conv-audio-flac', type: 'convert', fixture: 'h264_1080p30', engine: 'conversion', allowCopy: false, settings: v('flac', null, 'flac') },
  { id: 'conv-audio-wav', type: 'convert', fixture: 'h264_1080p30', engine: 'conversion', allowCopy: false, settings: v('wav', null, 'pcm-s16') },

  // --- same conversion through the manual pipeline (stage split + encoder latency)
  { id: 'pipe-h264-h264-mp4', type: 'convert', fixture: 'h264_1080p30', engine: 'pipeline', settings: v('mp4', 'avc', 'aac') },
  { id: 'pipe-h264-vp9-webm', type: 'convert', fixture: 'h264_1080p30', engine: 'pipeline', settings: v('webm', 'vp9', 'opus') },

  // --- timeline exports: worker vs main thread, hardware vs software
  { id: 'export-h264-worker', type: 'export', fixture: 'h264_1080p30', runIn: 'worker', settings: v('mp4', 'avc', 'aac') },
  { id: 'export-h264-main', type: 'export', fixture: 'h264_1080p30', runIn: 'main', settings: v('mp4', 'avc', 'aac') },
  { id: 'export-h264-hw', type: 'export', fixture: 'h264_1080p30', runIn: 'worker', settings: v('mp4', 'avc', 'aac', { hardwareAcceleration: 'prefer-hardware' }) },
  { id: 'export-h264-sw', type: 'export', fixture: 'h264_1080p30', runIn: 'worker', settings: v('mp4', 'avc', 'aac', { hardwareAcceleration: 'prefer-software' }) },
  { id: 'export-vp9-worker', type: 'export', fixture: 'h264_1080p30', runIn: 'worker', settings: v('webm', 'vp9', 'opus') },
  // effects: vintage filter, cross dissolve, animated sticker, lower third, cinematic adjustment layer
  { id: 'export-effects-worker', type: 'export', timeline: 'effects', fixture: 'h264_1080p30', runIn: 'worker', settings: v('mp4', 'avc', 'aac') },
  { id: 'export-effects-main', type: 'export', timeline: 'effects', fixture: 'h264_1080p30', runIn: 'main', settings: v('mp4', 'avc', 'aac') },
  { id: 'export-h264-4k-worker', type: 'export', fixture: 'h264_4k30', runIn: 'worker', settings: v('mp4', 'avc', 'aac', { width: 3840, height: 2160 }), projectSize: [3840, 2160] },
  // --- camera-like content (harder to encode than the gradient fixtures; see FIXTURES.camera_1080p30)
  { id: 'conv-camera-h264-mp4', type: 'convert', fixture: 'camera_1080p30', engine: 'conversion', allowCopy: false, settings: v('mp4', 'avc', 'aac') },
  { id: 'conv-camera-vp9-webm', type: 'convert', fixture: 'camera_1080p30', engine: 'conversion', allowCopy: false, settings: v('webm', 'vp9', 'opus') },
  { id: 'export-camera-worker', type: 'export', fixture: 'camera_1080p30', runIn: 'worker', settings: v('mp4', 'avc', 'aac') },
  { id: 'export-camera-main', type: 'export', fixture: 'camera_1080p30', runIn: 'main', settings: v('mp4', 'avc', 'aac') },
]
