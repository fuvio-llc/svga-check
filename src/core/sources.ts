/** Where a statement about a player comes from: the exact lines, at a fixed commit. */

const repository = (name: string, commit: string, folder: string) => (file: string, line: number): string =>
  `https://github.com/${name}/blob/${commit}/${folder}/${file}#L${line}`;

const android = repository(
  'svga/SVGAPlayer-Android',
  '662d0dc11824e35a3f3fcd247f491efce2bf5ec5',
  'library/src/main/java/com/opensource/svgaplayer',
);
const ios = repository('svga/SVGAPlayer-iOS', '2e469f1c90c66a54dc41f421c1fd80453aabf37d', 'Source');
const web = repository('svga/SVGAPlayer-Web', 'a218cbeca656a748d0384a06b07844e91e46b5fa', 'src');
const webLite = repository('svga/SVGAPlayer-Web-Lite', '5a4ad9deb02486165ba8b52fc6303b7a08bb8d5b', 'src');
const flutter = repository('5alafawyyy/flutter_svga', '09b9269', 'lib/src');
const format = repository('svga/SVGA-Format', 'a2e311655c6b6698cad1922bec466cb43369ac4d', 'proto');

export type Player = 'Android' | 'iOS' | 'SVGAPlayer-Web' | 'SVGAPlayer-Web-Lite' | 'flutter_svga';

export const SOURCES = {
  formatFps: format('svga.proto', 9),
  formatMatte: format('svga.proto', 16),
  androidAudioCount: android('SVGAVideoEntity.kt', 309),
  androidAudioLength: android('SVGAVideoEntity.kt', 214),
  androidAudioType: android('SVGAVideoEntity.kt', 269),
  androidMatte: android('drawer/SVGACanvasDrawer.kt', 39),
  androidPath: android('entities/SVGAPathEntity.kt', 38),
  androidScale: android('entities/SVGAVideoSpriteFrameEntity.kt', 69),
  androidPlacement: android('drawer/SVGACanvasDrawer.kt', 227),
  androidFps: android('SVGAImageView.kt', 141),
  iosFps: ios('SVGAPlayer.m', 115),
  iosPictureKey: ios('SVGAPlayer.m', 197),
  iosMatte: ios('SVGAPlayer.m', 214),
  iosPlacement: ios('SVGAContentLayer.m', 48),
  iosAspect: ios('SVGABitmapLayer.m', 27),
  iosAudioType: ios('SVGAVideoEntity.m', 143),
  iosPath: ios('SVGABezierPath.m', 56),
  webPictureType: web('Canvas/renderer.js', 42),
  webAudioType: web('Canvas/renderer.js', 59),
  webPictureSize: web('Canvas/renderer.js', 215),
  webScale: web('frameEntity.js', 46),
  webMatte: web('Canvas/renderer.js', 135),
  webMatteOrder: web('Canvas/renderer.js', 122),
  webFrames: web('Canvas/renderer.js', 161),
  webPath: web('Canvas/renderer.js', 426),
  webLiteAudio: webLite('parser/index.ts', 52),
  webLiteFrames: webLite('player/render.ts', 56),
  webLiteVersion: webLite('parser/index.ts', 47),
  webLitePath: webLite('player/render.ts', 307),
  webLitePlacement: webLite('player/render.ts', 80),
  flutterMatte: flutter('painter.dart', 63),
  flutterEmptyKey: flutter('painter.dart', 64),
  flutterPath: flutter('painter.dart', 267),
  flutterPlacement: flutter('painter.dart', 101),
  flutterVersion: flutter('parser.dart', 96),
  textureSize: 'https://registry.khronos.org/OpenGL-Refpages/es3.0/html/glGet.xhtml',
} as const;
