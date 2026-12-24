"use strict";
(() => {
  // src/core/budgets.ts
  var KB = 1024;
  var MB = 1024 * KB;
  var GUARANTEED_TEXTURE_SIDE = 2048;
  var SHARED = { maxPictureSide: GUARANTEED_TEXTURE_SIDE, maxOversize: 2 };
  var PRESETS = {
    default: { ...SHARED, maxMemory: 100 * MB, maxFileSize: 10 * MB, maxDrawnSprites: 200 },
    gift: { ...SHARED, maxMemory: 60 * MB, maxFileSize: 5 * MB, maxDrawnSprites: 150 },
    entrance: { ...SHARED, maxMemory: 30 * MB, maxFileSize: 3 * MB, maxDrawnSprites: 100 },
    "avatar-frame": { ...SHARED, maxMemory: 10 * MB, maxFileSize: 1 * MB, maxDrawnSprites: 60 },
    bubble: { ...SHARED, maxMemory: 4 * MB, maxFileSize: 500 * KB, maxDrawnSprites: 40 }
  };
  var PRESET_NAMES = Object.keys(PRESETS);
  var LOOPING_PRESETS = /* @__PURE__ */ new Set(["avatar-frame", "bubble"]);
  function isPresetName(value) {
    return Object.hasOwn(PRESETS, value);
  }

  // src/core/format.ts
  var KB2 = 1024;
  var MB2 = KB2 * 1024;
  function formatBytes(bytes) {
    if (bytes < KB2) return `${bytes} B`;
    if (bytes < MB2) return `${trim(bytes / KB2, bytes < 10 * KB2 ? 1 : 0)} KB`;
    return `${trim(bytes / MB2, bytes < 100 * MB2 ? 1 : 0)} MB`;
  }
  function formatNumber(value, digits = 1) {
    return trim(value, digits);
  }
  function trim(value, digits) {
    return String(Number(value.toFixed(digits)));
  }
  function plural(count, noun, many = `${noun}s`) {
    return `${count} ${count === 1 ? noun : many}`;
  }
  var UNITS = { "": 1, b: 1, kb: KB2, mb: MB2, gb: MB2 * KB2 };
  var LONGEST_LABEL = 60;
  function label(value) {
    const clean = value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "?");
    return clean.length > LONGEST_LABEL ? `${clean.slice(0, LONGEST_LABEL - 3)}...` : clean;
  }

  // src/core/asset.ts
  var PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
  function describeAsset(bytes) {
    return describePng(bytes) ?? describeJpeg(bytes) ?? describeWebp(bytes) ?? describeGif(bytes) ?? describeAudio(bytes) ?? { kind: "unknown" };
  }
  function hasText(bytes, at, value) {
    if (at + value.length > bytes.length) return false;
    for (let i = 0; i < value.length; i++) if (bytes[at + i] !== value.charCodeAt(i)) return false;
    return true;
  }
  function viewOf(bytes) {
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  function describePng(bytes) {
    if (bytes.length < 33 || !PNG_SIGNATURE.every((value, i) => bytes[i] === value)) return void 0;
    const view = viewOf(bytes);
    let truncated = true;
    for (let at = 8; at + 12 <= bytes.length; ) {
      if (hasText(bytes, at + 4, "IEND")) {
        truncated = false;
        break;
      }
      at += 12 + view.getUint32(at);
    }
    return { kind: "picture", format: "png", width: view.getUint32(16), height: view.getUint32(20), truncated };
  }
  function describeJpeg(bytes) {
    if (bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255) return void 0;
    const view = viewOf(bytes);
    let at = 2;
    while (at + 9 < bytes.length && bytes[at] === 255) {
      const marker = bytes[at + 1];
      const isFrameHeader = marker >= 192 && marker <= 207 && marker !== 196 && marker !== 200 && marker !== 204;
      if (isFrameHeader) {
        const truncated = bytes.lastIndexOf(217) < bytes.length - 64;
        return { kind: "picture", format: "jpeg", width: view.getUint16(at + 7), height: view.getUint16(at + 5), truncated };
      }
      at += marker === 255 ? 1 : 2 + view.getUint16(at + 2);
    }
    return { kind: "picture", format: "jpeg", width: 0, height: 0, truncated: true };
  }
  function describeWebp(bytes) {
    if (bytes.length < 30 || !hasText(bytes, 0, "RIFF") || !hasText(bytes, 8, "WEBP")) return void 0;
    const view = viewOf(bytes);
    const truncated = view.getUint32(4, true) + 8 > bytes.length;
    const picture = (width, height) => ({ kind: "picture", format: "webp", width, height, truncated });
    if (hasText(bytes, 12, "VP8X")) {
      return picture(1 + (view.getUint32(24, true) & 16777215), 1 + (view.getUint32(26, true) >>> 8));
    }
    if (hasText(bytes, 12, "VP8L")) {
      const bits = view.getUint32(21, true);
      return picture(1 + (bits & 16383), 1 + (bits >>> 14 & 16383));
    }
    return picture(view.getUint16(26, true) & 16383, view.getUint16(28, true) & 16383);
  }
  function describeGif(bytes) {
    if (bytes.length < 14 || !hasText(bytes, 0, "GIF8")) return void 0;
    const view = viewOf(bytes);
    const truncated = bytes[bytes.length - 1] !== 59;
    return { kind: "picture", format: "gif", width: view.getUint16(6, true), height: view.getUint16(8, true), truncated };
  }
  function describeAudio(bytes) {
    if (hasText(bytes, 0, "ID3")) return { kind: "audio", format: "mp3-id3" };
    if (bytes.length > 3 && bytes[0] === 255 && (bytes[1] & 224) === 224) return { kind: "audio", format: "mp3-raw" };
    const isOther = hasText(bytes, 0, "OggS") || hasText(bytes, 8, "WAVE") || hasText(bytes, 4, "ftyp");
    return isOther ? { kind: "audio", format: "other" } : void 0;
  }

  // src/core/movie.ts
  var MATTE_SUFFIX = ".matte";
  var VECTOR_SUFFIX = ".vector";
  var EMPTY_LAYOUT = { x: 0, y: 0, width: 0, height: 0 };
  function emptyMovie(container) {
    return { container, version: "", width: 0, height: 0, fps: 0, frames: 0, assets: /* @__PURE__ */ new Map(), sprites: [], audios: [] };
  }
  function isMatte(sprite) {
    return sprite.imageKey.endsWith(MATTE_SUFFIX);
  }
  function pictureKey(sprite) {
    return isMatte(sprite) ? sprite.imageKey.slice(0, -MATTE_SUFFIX.length) : sprite.imageKey;
  }
  function findAsset(movie, sprite) {
    return movie.assets.get(pictureKey(sprite)) ?? movie.assets.get(sprite.imageKey);
  }
  function resolveKeptShapes(frames) {
    let last = [];
    for (const frame of frames) {
      if (frame.shapes[0]?.geometry.type === "keep") frame.shapes = last;
      else last = frame.shapes;
    }
  }

  // src/core/analysis.ts
  var BYTES_PER_PIXEL = 4;
  function analyse(movie) {
    const assets = /* @__PURE__ */ new Map();
    const pictures = /* @__PURE__ */ new Map();
    let decodedBytes = 0;
    for (const [key, bytes] of movie.assets) {
      const info = describeAsset(bytes);
      assets.set(key, info);
      if (info.kind !== "picture") continue;
      const size = info.width * info.height * BYTES_PER_PIXEL;
      decodedBytes += size;
      pictures.set(key, { key, bytes, info, decodedBytes: size, sprites: [], drawnWidth: 0, drawnHeight: 0 });
    }
    const longest = movie.sprites.reduce((most, sprite) => Math.max(most, sprite.frames.length), 0);
    const drawnPerFrame = new Uint32Array(Math.max(0, Math.min(longest, movie.frames)));
    const sprites = movie.sprites.map((sprite, index) => measureSprite(movie, sprite, index, pictures, drawnPerFrame));
    return { movie, pictures, assets, sprites, drawnPerFrame, decodedBytes };
  }
  function measureSprite(movie, sprite, index, pictures, drawnPerFrame) {
    const picture = pictures.get(pictureKey(sprite)) ?? pictures.get(sprite.imageKey);
    picture?.sprites.push(index);
    let visibleFrames = 0;
    let firstVisibleFrame = -1;
    let lastVisibleFrame = -1;
    let hasShapes = false;
    sprite.frames.forEach((frame, at) => {
      if (frame.shapes.length > 0) hasShapes = true;
      if (at >= movie.frames || !isDrawn(frame, picture !== void 0, movie, isMatte(sprite))) return;
      visibleFrames++;
      if (firstVisibleFrame < 0) firstVisibleFrame = at;
      lastVisibleFrame = at;
      if (!isMatte(sprite)) drawnPerFrame[at]++;
      if (picture) growDrawnSize(picture, frame);
    });
    const hasAsset = findAsset(movie, sprite) !== void 0;
    return { index, sprite, picture, hasAsset, hasShapes, visibleFrames, firstVisibleFrame, lastVisibleFrame };
  }
  function growDrawnSize(picture, frame) {
    const { width, height } = drawnSize(frame);
    picture.drawnWidth = Math.max(picture.drawnWidth, width);
    picture.drawnHeight = Math.max(picture.drawnHeight, height);
  }
  function drawnSize(frame) {
    const { layout, transform } = frame;
    if (!transform) return { width: layout.width, height: layout.height };
    return {
      width: layout.width * Math.hypot(transform.a, transform.b),
      height: layout.height * Math.hypot(transform.c, transform.d)
    };
  }
  function isDrawn(frame, hasPicture, movie, isMatteLayer) {
    if (frame.alpha <= 0 && !isMatteLayer) return false;
    if (frame.shapes.length > 0) return true;
    return hasPicture && touchesCanvas(frame, movie);
  }
  function corners(frame) {
    const { width, height } = frame.layout;
    const { a, b, c, d, tx, ty } = frame.transform ?? { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
    return [
      [tx, ty],
      [a * width + tx, b * width + ty],
      [a * width + c * height + tx, b * width + d * height + ty],
      [c * height + tx, d * height + ty]
    ];
  }
  function touchesCanvas(frame, movie) {
    const points = corners(frame);
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    const [left, right] = [Math.min(...xs), Math.max(...xs)];
    const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
    return right > left && bottom > top && right > 0 && bottom > 0 && left < movie.width && top < movie.height;
  }
  function drawnIn(analysis, frame) {
    return analysis.drawnPerFrame[frame] ?? 0;
  }

  // src/core/facts.ts
  function collectFacts({ movie, pictures, sprites, drawnPerFrame, decodedBytes }, fileBytes) {
    const peak = drawnPerFrame.reduce((most, count2) => Math.max(most, count2), 0);
    const count = (test) => sprites.filter(({ index }) => test(index)).length;
    return {
      container: movie.container,
      version: movie.version,
      fileBytes,
      width: movie.width,
      height: movie.height,
      fps: movie.fps,
      frames: movie.frames,
      seconds: movie.fps > 0 ? movie.frames / movie.fps : 0,
      sprites: sprites.length,
      busiestFrame: { frame: Math.max(0, drawnPerFrame.indexOf(peak)), sprites: peak },
      assets: movie.assets.size,
      pictures: [...pictures.values()].map(({ key, info, bytes, sprites: users, decodedBytes: memory, drawnWidth, drawnHeight }) => ({
        key,
        format: info.format,
        width: info.width,
        height: info.height,
        bytes: bytes.length,
        decodedBytes: memory,
        usedBy: users.length,
        drawnWidth,
        drawnHeight
      })),
      pictureBytes: [...pictures.values()].reduce((sum, { bytes }) => sum + bytes.length, 0),
      decodedBytes,
      audio: movie.audios.map((track) => ({ ...track, bytes: movie.assets.get(track.key)?.length ?? 0 })),
      mattes: {
        layers: movie.sprites.filter(isMatte).length,
        cutSprites: movie.sprites.filter(({ matteKey }) => matteKey !== "").length
      },
      spritesWithShapes: count((index) => sprites[index]?.hasShapes === true),
      spritesWithClipPath: movie.sprites.filter(({ frames }) => frames.some(({ clipPath }) => clipPath !== "")).length
    };
  }
  var PHONE_SCREEN_BYTES = 1080 * 2400 * 4;
  function phoneScreens(decodedBytes) {
    return decodedBytes / PHONE_SCREEN_BYTES;
  }

  // src/core/limits.ts
  var MB3 = 1024 * 1024;
  var DEFAULT_LIMITS = {
    maxFileBytes: 128 * MB3,
    maxInflatedBytes: 256 * MB3,
    maxFrameEntries: 1e6,
    maxItems: 2e4
  };
  var LimitError = class extends Error {
    constructor(what) {
      super(`the file holds more than this tool reads: ${what}`);
      this.what = what;
    }
    what;
  };
  var Meter = class {
    constructor(limits) {
      this.limits = limits;
    }
    limits;
    frameEntries = 0;
    items = 0;
    frameEntry() {
      if (++this.frameEntries > this.limits.maxFrameEntries) {
        throw new LimitError(`more than ${this.limits.maxFrameEntries} sprite frames and shapes`);
      }
    }
    item() {
      if (++this.items > this.limits.maxItems) throw new LimitError(`more than ${this.limits.maxItems} pictures and sprites`);
    }
  };

  // src/core/decode-proto.ts
  var LINE_CAPS = ["butt", "round", "square"];
  var LINE_JOINS = ["miter", "round", "bevel"];
  var SHAPE_TYPES = ["path", "rect", "ellipse", "keep"];
  function decodeMovie(reader, movie, meter) {
    while (reader.next()) {
      if (reader.field === 1) movie.version = reader.string();
      else if (reader.field === 2) decodeParams(reader.message(), movie);
      else if (reader.field === 3) decodeAsset(reader.message(), movie, meter);
      else if (reader.field === 4) movie.sprites.push(decodeSprite(reader.message(), meter));
      else if (reader.field === 5) movie.audios.push(decodeAudio(reader.message(), meter));
      else reader.skip();
    }
  }
  function decodeParams(reader, movie) {
    while (reader.next()) {
      if (reader.field === 1) movie.width = reader.float();
      else if (reader.field === 2) movie.height = reader.float();
      else if (reader.field === 3) movie.fps = reader.int32();
      else if (reader.field === 4) movie.frames = reader.int32();
      else reader.skip();
    }
  }
  function decodeAsset(reader, movie, meter) {
    meter.item();
    let key = "";
    let bytes = new Uint8Array(0);
    while (reader.next()) {
      if (reader.field === 1) key = reader.string();
      else if (reader.field === 2) bytes = reader.data();
      else reader.skip();
    }
    movie.assets.set(key, bytes);
  }
  function decodeSprite(reader, meter) {
    meter.item();
    const frames = [];
    let imageKey = "";
    let matteKey = "";
    while (reader.next()) {
      if (reader.field === 1) imageKey = reader.string();
      else if (reader.field === 2) frames.push(decodeFrame(reader.message(), meter));
      else if (reader.field === 3) matteKey = reader.string();
      else reader.skip();
    }
    resolveKeptShapes(frames);
    return { imageKey, matteKey, frames };
  }
  function decodeFrame(reader, meter) {
    meter.frameEntry();
    const shapes = [];
    let alpha = 0;
    let layout = EMPTY_LAYOUT;
    let transform = null;
    let clipPath = "";
    while (reader.next()) {
      if (reader.field === 1) alpha = reader.float();
      else if (reader.field === 2) layout = decodeLayout(reader.message());
      else if (reader.field === 3) transform = decodeTransform(reader.message());
      else if (reader.field === 4) clipPath = reader.string();
      else if (reader.field === 5) shapes.push(decodeShape(reader.message(), meter));
      else reader.skip();
    }
    return { alpha, layout, transform, clipPath, shapes };
  }
  function decodeFloats(reader, count) {
    const values = new Array(count + 1).fill(void 0);
    while (reader.next()) {
      if (reader.field <= count) values[reader.field] = reader.float();
      else reader.skip();
    }
    return values;
  }
  function decodeLayout(reader) {
    const [, x = 0, y = 0, width = 0, height = 0] = decodeFloats(reader, 4);
    return { x, y, width, height };
  }
  function decodeTransform(reader) {
    const [, a, b = 0, c = 0, d, tx = 0, ty = 0] = decodeFloats(reader, 6);
    return { a: a ?? 0, b, c, d: d ?? 0, tx, ty, scaleOmitted: a === void 0 || d === void 0 };
  }
  function decodeShape(reader, meter) {
    meter.frameEntry();
    let type = 0;
    let style = null;
    let transform = null;
    let d = "";
    let args = [];
    while (reader.next()) {
      if (reader.field === 1) type = reader.int32();
      else if (reader.field === 2) d = decodePath(reader.message());
      else if (reader.field === 3) args = decodeFloats(reader.message(), 5);
      else if (reader.field === 4) args = decodeFloats(reader.message(), 4);
      else if (reader.field === 10) style = decodeStyle(reader.message());
      else if (reader.field === 11) transform = decodeTransform(reader.message());
      else reader.skip();
    }
    return { geometry: buildGeometry(SHAPE_TYPES[type] ?? "path", d, args), style, transform };
  }
  function buildGeometry(type, d, args) {
    const [, first = 0, second = 0, third = 0, fourth = 0, cornerRadius = 0] = args;
    if (type === "path") return { type, d };
    if (type === "rect") return { type, x: first, y: second, width: third, height: fourth, cornerRadius };
    if (type === "ellipse") return { type, x: first, y: second, radiusX: third, radiusY: fourth };
    return { type };
  }
  function decodePath(reader) {
    let d = "";
    while (reader.next()) {
      if (reader.field === 1) d = reader.string();
      else reader.skip();
    }
    return d;
  }
  function decodeStyle(reader) {
    const dash = [0, 0, 0];
    let fill = null;
    let stroke = null;
    let strokeWidth = 0;
    let lineCap = 0;
    let lineJoin = 0;
    let miterLimit = 0;
    while (reader.next()) {
      if (reader.field === 1) fill = decodeColor(reader.message());
      else if (reader.field === 2) stroke = decodeColor(reader.message());
      else if (reader.field === 3) strokeWidth = reader.float();
      else if (reader.field === 4) lineCap = reader.int32();
      else if (reader.field === 5) lineJoin = reader.int32();
      else if (reader.field === 6) miterLimit = reader.float();
      else if (reader.field >= 7 && reader.field <= 9) dash[reader.field - 7] = reader.float();
      else reader.skip();
    }
    return {
      fill,
      stroke,
      strokeWidth,
      lineCap: LINE_CAPS[lineCap] ?? "butt",
      lineJoin: LINE_JOINS[lineJoin] ?? "miter",
      miterLimit,
      dash
    };
  }
  function decodeColor(reader) {
    const [, red = 0, green = 0, blue = 0, alpha = 0] = decodeFloats(reader, 4);
    return [red, green, blue, alpha];
  }
  function decodeAudio(reader, meter) {
    meter.item();
    let key = "";
    const numbers = [0, 0, 0, 0];
    while (reader.next()) {
      if (reader.field === 1) key = reader.string();
      else if (reader.field >= 2 && reader.field <= 5) numbers[reader.field - 2] = reader.int32();
      else reader.skip();
    }
    const [startFrame = 0, endFrame = 0, startTime = 0, totalTime = 0] = numbers;
    return { key, startFrame, endFrame, startTime, totalTime };
  }

  // src/core/decode-legacy.ts
  var text = new TextDecoder();
  function decodeSpec(json, entries, movie, meter) {
    const spec = asObject(JSON.parse(text.decode(json)));
    const params = asObject(spec["movie"]);
    const viewBox = asObject(params["viewBox"]);
    movie.version = asString(spec["ver"]);
    movie.width = asNumber(viewBox["width"]);
    movie.height = asNumber(viewBox["height"]);
    movie.fps = Math.trunc(asNumber(params["fps"]));
    movie.frames = Math.trunc(asNumber(params["frames"]));
    for (const [key, fileName] of Object.entries(asObject(spec["images"]))) {
      meter.item();
      movie.assets.set(key.replace(/\.matte$/, ""), findPicture(asString(fileName), key, entries) ?? new Uint8Array(0));
    }
    for (const sprite of asList(spec["sprites"])) movie.sprites.push(decodeSprite2(asObject(sprite), meter));
  }
  function linkArchivePictures(movie, entries) {
    const longestFileName = 512;
    for (const [key, bytes] of movie.assets) {
      if (bytes.length > longestFileName) continue;
      const picture = findPicture(text.decode(bytes), key, entries);
      if (picture) movie.assets.set(key, picture);
    }
  }
  function findPicture(fileName, key, entries) {
    return entries.get(fileName) ?? entries.get(`${fileName}.png`) ?? entries.get(`${key}.png`);
  }
  function decodeSprite2(json, meter) {
    meter.item();
    const frames = asList(json["frames"]).map((frame) => decodeFrame2(asObject(frame), meter));
    resolveKeptShapes(frames);
    return { imageKey: asString(json["imageKey"]), matteKey: asString(json["matteKey"]), frames };
  }
  function decodeFrame2(json, meter) {
    meter.frameEntry();
    const layout = asObject(json["layout"]);
    return {
      alpha: asNumber(json["alpha"]),
      layout: json["layout"] ? { x: asNumber(layout["x"]), y: asNumber(layout["y"]), width: asNumber(layout["width"]), height: asNumber(layout["height"]) } : EMPTY_LAYOUT,
      transform: decodeTransform2(json["transform"]),
      clipPath: asString(json["clipPath"]),
      shapes: asList(json["shapes"]).map((shape) => decodeShape2(asObject(shape), meter))
    };
  }
  function decodeTransform2(value) {
    if (!value) return null;
    const json = asObject(value);
    const number = (key, otherwise) => json[key] === void 0 ? otherwise : asNumber(json[key]);
    return {
      a: number("a", 1),
      b: number("b", 0),
      c: number("c", 0),
      d: number("d", 1),
      tx: number("tx", 0),
      ty: number("ty", 0),
      scaleOmitted: false
    };
  }
  function decodeShape2(json, meter) {
    meter.frameEntry();
    return {
      geometry: decodeGeometry(asString(json["type"]), asObject(json["args"])),
      style: json["styles"] ? decodeStyle2(asObject(json["styles"])) : null,
      transform: decodeTransform2(json["transform"])
    };
  }
  function decodeGeometry(type, args) {
    const x = asNumber(args["x"]);
    const y = asNumber(args["y"]);
    if (type === "keep") return { type };
    if (type === "ellipse") return { type, x, y, radiusX: asNumber(args["radiusX"]), radiusY: asNumber(args["radiusY"]) };
    if (type !== "rect") return { type: "path", d: asString(args["d"]) };
    const [width, height, cornerRadius] = [asNumber(args["width"]), asNumber(args["height"]), asNumber(args["cornerRadius"])];
    return { type, x, y, width, height, cornerRadius };
  }
  function decodeStyle2(json) {
    const lineCap = asString(json["lineCap"]);
    const lineJoin = asString(json["lineJoin"]);
    const [dash, gap, offset] = asList(json["lineDash"]).map(asNumber);
    return {
      fill: decodeColor2(json["fill"]),
      stroke: decodeColor2(json["stroke"]),
      strokeWidth: asNumber(json["strokeWidth"]),
      lineCap: lineCap === "round" || lineCap === "square" ? lineCap : "butt",
      lineJoin: lineJoin === "round" || lineJoin === "bevel" ? lineJoin : "miter",
      miterLimit: asNumber(json["miterLimit"]),
      dash: [dash ?? 0, gap ?? 0, offset ?? 0]
    };
  }
  function decodeColor2(value) {
    const parts = asList(value);
    if (parts.length !== 4) return null;
    return [asNumber(parts[0]), asNumber(parts[1]), asNumber(parts[2]), asNumber(parts[3])];
  }
  function asObject(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value) ? value : {};
  }
  function asList(value) {
    return Array.isArray(value) ? value : [];
  }
  function asString(value) {
    return typeof value === "string" ? value : "";
  }
  function asNumber(value) {
    return typeof value === "number" && Number.isFinite(value) ? value : 0;
  }

  // src/core/inflate.ts
  var MAX_CODE_BITS = 15;
  var END_OF_BLOCK = 256;
  var LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  var LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  var DISTANCE_BASE = [
    1,
    2,
    3,
    4,
    5,
    7,
    9,
    13,
    17,
    25,
    33,
    49,
    65,
    97,
    129,
    193,
    257,
    385,
    513,
    769,
    1025,
    1537,
    2049,
    3073,
    4097,
    6145,
    8193,
    12289,
    16385,
    24577
  ];
  var DISTANCE_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  var CODE_LENGTH_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
  var Stop = class extends Error {
    constructor(status) {
      super(status);
      this.status = status;
    }
    status;
  };
  function buildTable(lengths) {
    const counts = new Uint16Array(MAX_CODE_BITS + 1);
    let bits = 0;
    for (const length of lengths) {
      if (length > 0) counts[length]++;
      if (length > bits) bits = length;
    }
    const nextCode = new Uint16Array(MAX_CODE_BITS + 2);
    let code = 0;
    for (let length = 1; length <= bits; length++) {
      nextCode[length] = code;
      code = code + counts[length] << 1;
      if (code > 2 << length) throw new Stop("corrupt");
    }
    const entries = new Uint16Array(1 << bits);
    lengths.forEach((length, symbol) => {
      if (length === 0) return;
      const start = reverseBits(nextCode[length]++, length);
      for (let i = start; i < entries.length; i += 1 << length) entries[i] = symbol << 4 | length;
    });
    return { entries, bits };
  }
  function reverseBits(value, count) {
    let out = 0;
    for (let i = 0; i < count; i++) out |= (value >> i & 1) << count - 1 - i;
    return out;
  }
  var fixedTables;
  function getFixedTables() {
    if (!fixedTables) {
      const literals = new Uint8Array(288).fill(8, 0, 144).fill(9, 144, 256).fill(7, 256, 280).fill(8, 280);
      fixedTables = { literals: buildTable(literals), distances: buildTable(new Uint8Array(30).fill(5)) };
    }
    return fixedTables;
  }
  var Inflater = class {
    constructor(input, maxBytes) {
      this.input = input;
      this.maxBytes = maxBytes;
      this.output = new Uint8Array(Math.min(maxBytes, Math.max(1024, input.length * 2)));
    }
    input;
    maxBytes;
    position = 0;
    bitBuffer = 0;
    bitCount = 0;
    output;
    length = 0;
    run() {
      let status = "ok";
      try {
        while (!this.block()) ;
      } catch (error) {
        if (!(error instanceof Stop)) throw error;
        status = error.status;
      }
      const consumed = this.position - (this.bitCount >> 3);
      return { bytes: this.output.subarray(0, this.length), status, consumed };
    }
    /** Decodes one block; true when it was the last one. */
    block() {
      const isLast = this.take(1) === 1;
      const type = this.take(2);
      if (type === 0) this.stored();
      else if (type === 1) this.compressed(getFixedTables());
      else if (type === 2) this.compressed(this.dynamicTables());
      else throw new Stop("corrupt");
      return isLast;
    }
    stored() {
      this.position -= this.bitCount >> 3;
      this.bitBuffer = this.bitCount = 0;
      const { input } = this;
      if (this.position + 4 > input.length) throw new Stop("truncated");
      const size = input[this.position] | input[this.position + 1] << 8;
      const check = input[this.position + 2] | input[this.position + 3] << 8;
      if ((size ^ check) !== 65535) throw new Stop("corrupt");
      this.position += 4;
      const available = Math.min(size, input.length - this.position);
      this.reserve(available);
      this.output.set(input.subarray(this.position, this.position + available), this.length);
      this.length += available;
      this.position += available;
      if (available < size) throw new Stop("truncated");
    }
    dynamicTables() {
      const literalCount = this.take(5) + 257;
      const distanceCount = this.take(5) + 1;
      const codeLengthCount = this.take(4) + 4;
      const codeLengths = new Uint8Array(19);
      for (let i = 0; i < codeLengthCount; i++) codeLengths[CODE_LENGTH_ORDER[i]] = this.take(3);
      const lengths = this.readLengths(buildTable(codeLengths), literalCount + distanceCount);
      return {
        literals: buildTable(lengths.subarray(0, literalCount)),
        distances: buildTable(lengths.subarray(literalCount))
      };
    }
    readLengths(table, count) {
      const lengths = new Uint8Array(count);
      let at = 0;
      while (at < count) {
        const symbol = this.symbol(table);
        if (symbol < 16) {
          lengths[at++] = symbol;
          continue;
        }
        if (symbol === 16 && at === 0) throw new Stop("corrupt");
        const value = symbol === 16 ? lengths[at - 1] : 0;
        const repeat = symbol === 16 ? 3 + this.take(2) : symbol === 17 ? 3 + this.take(3) : 11 + this.take(7);
        if (at + repeat > count) throw new Stop("corrupt");
        lengths.fill(value, at, at + repeat);
        at += repeat;
      }
      return lengths;
    }
    compressed(tables) {
      for (; ; ) {
        const symbol = this.symbol(tables.literals);
        if (symbol === END_OF_BLOCK) return;
        if (symbol < END_OF_BLOCK) {
          if (this.length === this.output.length) this.reserve(1);
          this.output[this.length++] = symbol;
          continue;
        }
        const lengthBase = LENGTH_BASE[symbol - 257];
        if (lengthBase === void 0) throw new Stop("corrupt");
        const length = lengthBase + this.take(LENGTH_EXTRA[symbol - 257]);
        const distanceSymbol = this.symbol(tables.distances);
        const distanceBase = DISTANCE_BASE[distanceSymbol];
        if (distanceBase === void 0) throw new Stop("corrupt");
        this.copy(length, distanceBase + this.take(DISTANCE_EXTRA[distanceSymbol]));
      }
    }
    copy(length, distance) {
      if (distance > this.length) throw new Stop("corrupt");
      this.reserve(length);
      const { output } = this;
      let to = this.length;
      let from = to - distance;
      for (const end = to + length; to < end; ) output[to++] = output[from++];
      this.length = to;
    }
    symbol(table) {
      this.fill();
      const entry = table.entries[this.bitBuffer & table.entries.length - 1];
      const length = entry & 15;
      if (length === 0) throw new Stop(this.bitCount < table.bits ? "truncated" : "corrupt");
      if (length > this.bitCount) throw new Stop("truncated");
      this.bitBuffer >>>= length;
      this.bitCount -= length;
      return entry >> 4;
    }
    take(count) {
      if (count === 0) return 0;
      this.fill();
      if (count > this.bitCount) throw new Stop("truncated");
      const value = this.bitBuffer & (1 << count) - 1;
      this.bitBuffer >>>= count;
      this.bitCount -= count;
      return value;
    }
    fill() {
      while (this.bitCount < MAX_CODE_BITS && this.position < this.input.length) {
        this.bitBuffer |= this.input[this.position++] << this.bitCount;
        this.bitCount += 8;
      }
    }
    reserve(extra) {
      const needed = this.length + extra;
      if (needed > this.maxBytes) throw new Stop("too-large");
      if (needed <= this.output.length) return;
      const grown = new Uint8Array(Math.min(this.maxBytes, Math.max(needed, this.output.length * 2)));
      grown.set(this.output.subarray(0, this.length));
      this.output = grown;
    }
  };
  function inflateRaw(input, maxBytes) {
    return new Inflater(input, maxBytes).run();
  }
  function looksLikeZlib(input) {
    if (input.length < 2) return false;
    const method = input[0];
    const flags = input[1];
    return (method & 15) === 8 && method >> 4 <= 7 && (method << 8 | flags) % 31 === 0 && (flags & 32) === 0;
  }
  var ZLIB_HEADER_BYTES = 2;
  var ZLIB_CHECKSUM_BYTES = 4;
  function inflateZlib(input, maxBytes) {
    const raw = inflateRaw(input.subarray(ZLIB_HEADER_BYTES), maxBytes);
    const end = ZLIB_HEADER_BYTES + raw.consumed;
    if (raw.status !== "ok") return { ...raw, consumed: end };
    if (end + ZLIB_CHECKSUM_BYTES > input.length) return { ...raw, status: "truncated", consumed: input.length };
    const expected = new DataView(input.buffer, input.byteOffset + end, ZLIB_CHECKSUM_BYTES).getUint32(0);
    const status = adler32(raw.bytes) === expected ? "ok" : "corrupt";
    return { bytes: raw.bytes, status, consumed: end + ZLIB_CHECKSUM_BYTES };
  }
  function adler32(bytes) {
    const chunk = 3800;
    let a = 1;
    let b = 0;
    for (let start = 0; start < bytes.length; start += chunk) {
      const end = Math.min(bytes.length, start + chunk);
      for (let i = start; i < end; i++) {
        a += bytes[i];
        b += a;
      }
      a %= 65521;
      b %= 65521;
    }
    return (b << 16 | a) >>> 0;
  }

  // src/core/protobuf.ts
  var ProtobufError = class extends Error {
    constructor(reason) {
      super(`protobuf data is ${reason}`);
      this.reason = reason;
    }
    reason;
  };
  var WIRE_VARINT = 0;
  var WIRE_FIXED64 = 1;
  var WIRE_LENGTH = 2;
  var WIRE_FIXED32 = 5;
  var MAX_VARINT_BYTES = 10;
  var text2 = new TextDecoder();
  var ProtobufReader = class _ProtobufReader {
    constructor(bytes) {
      this.bytes = bytes;
      this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    }
    bytes;
    /** Number of the field that `next()` has just found. */
    field = 0;
    wire = 0;
    position = 0;
    view;
    /** Moves to the next field; false at the end of the message. */
    next() {
      if (this.position >= this.bytes.length) return false;
      const key = this.varint();
      this.field = Math.floor(key / 8);
      this.wire = key % 8;
      if (this.field === 0) throw new ProtobufError("malformed");
      return true;
    }
    skip() {
      if (this.wire === WIRE_VARINT) this.varint();
      else if (this.wire === WIRE_FIXED64) this.advance(8);
      else if (this.wire === WIRE_LENGTH) this.advance(this.varint());
      else if (this.wire === WIRE_FIXED32) this.advance(4);
      else throw new ProtobufError("malformed");
    }
    /** int32 / enum value. A field of another wire type is skipped and reads as 0, as an unknown field would. */
    int32() {
      if (this.wire !== WIRE_VARINT) return this.skipTo(0);
      let low = 0;
      for (let i = 0; i < MAX_VARINT_BYTES; i++) {
        const byte = this.byte();
        if (i < 5) low |= (byte & 127) << 7 * i;
        if (byte < 128) return low | 0;
      }
      throw new ProtobufError("malformed");
    }
    float() {
      if (this.wire !== WIRE_FIXED32) return this.skipTo(0);
      const at = this.position;
      this.advance(4);
      return this.view.getFloat32(at, true);
    }
    /** A view into the source, not a copy. */
    data() {
      if (this.wire !== WIRE_LENGTH) return this.skipTo(new Uint8Array(0));
      const size = this.varint();
      const start = this.position;
      this.advance(size);
      return this.bytes.subarray(start, start + size);
    }
    string() {
      return text2.decode(this.data());
    }
    message() {
      return new _ProtobufReader(this.data());
    }
    skipTo(value) {
      this.skip();
      return value;
    }
    varint() {
      let value = 0;
      let scale = 1;
      for (let i = 0; i < MAX_VARINT_BYTES; i++) {
        const byte = this.byte();
        value += (byte & 127) * scale;
        if (byte < 128) return value;
        scale *= 128;
      }
      throw new ProtobufError("malformed");
    }
    byte() {
      const byte = this.bytes[this.position];
      if (byte === void 0) throw new ProtobufError("truncated");
      this.position++;
      return byte;
    }
    advance(count) {
      if (this.position + count > this.bytes.length) throw new ProtobufError("truncated");
      this.position += count;
    }
  };

  // src/core/zip.ts
  var END_RECORD = 101010256;
  var DIRECTORY_RECORD = 33639248;
  var LOCAL_RECORD = 67324752;
  var END_RECORD_BYTES = 22;
  var DIRECTORY_RECORD_BYTES = 46;
  var LOCAL_RECORD_BYTES = 30;
  var MAX_COMMENT_BYTES = 65535;
  var text3 = new TextDecoder();
  function looksLikeZip(bytes) {
    return bytes[0] === 80 && bytes[1] === 75 && bytes[2] === 3 && bytes[3] === 4;
  }
  function readZip(bytes, maxBytes, meter) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const entries = /* @__PURE__ */ new Map();
    const broken = [];
    const end = findEndRecord(view);
    if (end < 0) return { entries, broken, status: "truncated" };
    const count = view.getUint16(end + 10, true);
    let at = view.getUint32(end + 16, true);
    let left = maxBytes;
    for (let i = 0; i < count; i++) {
      if (at + DIRECTORY_RECORD_BYTES > bytes.length || view.getUint32(at, true) !== DIRECTORY_RECORD) {
        return { entries, broken, status: "corrupt" };
      }
      meter.item();
      const nameLength = view.getUint16(at + 28, true);
      const name = text3.decode(bytes.subarray(at + DIRECTORY_RECORD_BYTES, at + DIRECTORY_RECORD_BYTES + nameLength));
      if (!name.endsWith("/")) {
        const { data, status } = readEntry(bytes, view, at, left);
        if (status === "too-large") return { entries, broken, status };
        if (status !== "ok") broken.push(name);
        left -= data.length;
        entries.set(name, data);
      }
      at += DIRECTORY_RECORD_BYTES + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    }
    return { entries, broken, status: "ok" };
  }
  function findEndRecord(view) {
    const last = view.byteLength - END_RECORD_BYTES;
    for (let at = last; at >= 0 && at >= last - MAX_COMMENT_BYTES; at--) {
      if (view.getUint32(at, true) === END_RECORD) return at;
    }
    return -1;
  }
  function readEntry(bytes, view, directory, maxBytes) {
    const nothing = new Uint8Array(0);
    const method = view.getUint16(directory + 10, true);
    const size = view.getUint32(directory + 20, true);
    const local = view.getUint32(directory + 42, true);
    if (local + LOCAL_RECORD_BYTES > bytes.length || view.getUint32(local, true) !== LOCAL_RECORD) {
      return { data: nothing, status: "corrupt" };
    }
    const start = local + LOCAL_RECORD_BYTES + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    if (start + size > bytes.length) return { data: nothing, status: "truncated" };
    const packed = bytes.subarray(start, start + size);
    if (method === 0) return size > maxBytes ? { data: nothing, status: "too-large" } : { data: packed, status: "ok" };
    if (method !== 8) return { data: nothing, status: "corrupt" };
    const result = inflateRaw(packed, maxBytes);
    return { data: result.bytes, status: result.status };
  }

  // src/core/open.ts
  function openSvga(bytes, limits) {
    if (bytes.length === 0) return { movie: null, damage: { rule: "not-svga", message: "the file is empty" } };
    if (bytes.length > limits.maxFileBytes) return { movie: null, damage: tooLarge(`${formatBytes(bytes.length)} on disk`) };
    if (looksLikeZip(bytes)) return openArchive(bytes, limits);
    if (looksLikeZlib(bytes)) return openZlib(bytes, limits);
    return { movie: null, damage: { rule: "not-svga", message: describeForeignFile(bytes) } };
  }
  function openZlib(bytes, limits) {
    const inflated = inflateZlib(bytes, limits.maxInflatedBytes);
    const movie = emptyMovie("2.x");
    const damage = guard(() => decodeMovie(new ProtobufReader(inflated.bytes), movie, new Meter(limits)));
    const isEmpty = movie.assets.size === 0 && movie.sprites.length === 0 && movie.frames === 0;
    return { movie: isEmpty ? null : movie, damage: describeStatus(inflated.status, limits) ?? damage };
  }
  function openArchive(bytes, limits) {
    const meter = new Meter(limits);
    const movie = emptyMovie("1.x");
    let hasContent = false;
    let archiveDamage = null;
    const damage = guard(() => {
      const { entries, broken, status } = readZip(bytes, limits.maxInflatedBytes, meter);
      archiveDamage = describeStatus(status, limits) ?? describeBroken(broken);
      const binary = entries.get("movie.binary");
      const spec = entries.get("movie.spec");
      hasContent = (binary ?? spec) !== void 0;
      if (binary) {
        decodeMovie(new ProtobufReader(binary), movie, meter);
        linkArchivePictures(movie, entries);
      } else if (spec) {
        decodeSpec(spec, entries, movie, meter);
      }
    });
    const reason = archiveDamage ?? damage;
    if (hasContent) return { movie, damage: reason };
    return { movie: null, damage: reason ?? { rule: "not-svga", message: "a zip archive without movie.binary or movie.spec" } };
  }
  function guard(read) {
    try {
      read();
      return null;
    } catch (error) {
      if (error instanceof LimitError) return tooLarge(error.what);
      if (error instanceof ProtobufError) {
        return damaged(error.reason === "truncated" ? "the data ends in the middle" : "the data does not follow the SVGA format");
      }
      if (error instanceof SyntaxError) return damaged("movie.spec is not valid JSON");
      if (error instanceof RangeError) return damaged("the data points outside the file");
      throw error;
    }
  }
  function describeStatus(status, limits) {
    if (status === "truncated") return damaged("the end of the file is missing");
    if (status === "corrupt") return damaged("the compressed data is broken");
    if (status === "too-large") return tooLarge(`more than ${formatBytes(limits.maxInflatedBytes)} unpacked`);
    return null;
  }
  function describeBroken(names) {
    return names.length > 0 ? damaged(`cannot unpack ${names.slice(0, 5).map((name) => `"${label(name)}"`).join(", ")}`) : null;
  }
  var damaged = (message) => ({ rule: "file-damaged", message });
  var tooLarge = (what) => ({ rule: "file-too-large", message: `stopped reading: ${what}` });
  function describeForeignFile(bytes) {
    const start = new TextDecoder().decode(bytes.subarray(0, 64)).trimStart().toLowerCase();
    if (start.startsWith("<svg")) return "this is an SVG drawing, not an SVGA animation";
    if (start.startsWith("<")) return "this is a web page or XML, perhaps an error page that was saved as .svga";
    if (start.startsWith("{") || start.startsWith("[")) return "this is JSON, perhaps an error answer or a Lottie file";
    return "the file does not start like an SVGA file";
  }

  // src/core/sources.ts
  var repository = (name, commit, folder) => (file, line) => `https://github.com/${name}/blob/${commit}/${folder}/${file}#L${line}`;
  var android = repository(
    "svga/SVGAPlayer-Android",
    "662d0dc11824e35a3f3fcd247f491efce2bf5ec5",
    "library/src/main/java/com/opensource/svgaplayer"
  );
  var ios = repository("svga/SVGAPlayer-iOS", "2e469f1c90c66a54dc41f421c1fd80453aabf37d", "Source");
  var web = repository("svga/SVGAPlayer-Web", "a218cbeca656a748d0384a06b07844e91e46b5fa", "src");
  var webLite = repository("svga/SVGAPlayer-Web-Lite", "5a4ad9deb02486165ba8b52fc6303b7a08bb8d5b", "src");
  var flutter = repository("5alafawyyy/flutter_svga", "09b9269", "lib/src");
  var format = repository("svga/SVGA-Format", "a2e311655c6b6698cad1922bec466cb43369ac4d", "proto");
  var SOURCES = {
    formatFps: format("svga.proto", 9),
    formatMatte: format("svga.proto", 16),
    androidAudioCount: android("SVGAVideoEntity.kt", 309),
    androidAudioLength: android("SVGAVideoEntity.kt", 214),
    androidAudioType: android("SVGAVideoEntity.kt", 269),
    androidMatte: android("drawer/SVGACanvasDrawer.kt", 39),
    androidPath: android("entities/SVGAPathEntity.kt", 38),
    androidScale: android("entities/SVGAVideoSpriteFrameEntity.kt", 69),
    androidPlacement: android("drawer/SVGACanvasDrawer.kt", 227),
    androidFps: android("SVGAImageView.kt", 141),
    iosFps: ios("SVGAPlayer.m", 115),
    iosPictureKey: ios("SVGAPlayer.m", 197),
    iosMatte: ios("SVGAPlayer.m", 214),
    iosPlacement: ios("SVGAContentLayer.m", 48),
    iosAspect: ios("SVGABitmapLayer.m", 27),
    iosAudioType: ios("SVGAVideoEntity.m", 143),
    iosPath: ios("SVGABezierPath.m", 56),
    webPictureType: web("Canvas/renderer.js", 42),
    webAudioType: web("Canvas/renderer.js", 59),
    webPictureSize: web("Canvas/renderer.js", 215),
    webScale: web("frameEntity.js", 46),
    webMatte: web("Canvas/renderer.js", 135),
    webMatteOrder: web("Canvas/renderer.js", 122),
    webFrames: web("Canvas/renderer.js", 161),
    webPath: web("Canvas/renderer.js", 426),
    webLiteAudio: webLite("parser/index.ts", 52),
    webLiteFrames: webLite("player/render.ts", 56),
    webLiteVersion: webLite("parser/index.ts", 47),
    webLitePath: webLite("player/render.ts", 307),
    webLitePlacement: webLite("player/render.ts", 80),
    flutterMatte: flutter("painter.dart", 63),
    flutterEmptyKey: flutter("painter.dart", 64),
    flutterPath: flutter("painter.dart", 267),
    flutterPlacement: flutter("painter.dart", 101),
    flutterVersion: flutter("parser.dart", 96),
    textureSize: "https://registry.khronos.org/OpenGL-Refpages/es3.0/html/glGet.xhtml"
  };

  // src/core/rules/audio.ts
  function reportTracks(tracks, message, detail = describeRange) {
    if (tracks.length === 0) return null;
    return { message: message(plural(tracks.length, "sound")), items: tracks.map((track) => `"${label(track.key)}"${detail(track)}`) };
  }
  var describeRange = ({ startFrame, endFrame }) => ` frames ${startFrame} to ${endFrame}`;
  var noDetail = () => "";
  function infoOf({ analysis }, track) {
    return analysis.assets.get(track.key);
  }
  var audioMissing = {
    id: "audio-missing",
    level: "error",
    title: "A sound is listed, but its data is not in the file",
    why: "It stays silent. On Android it is worse when the file has another sound that does work: the player waits until all listed sounds are loaded, so the animation never starts.",
    ask: "Export again with the sound included, or without the sound layer.",
    players: ["Android"],
    sources: [SOURCES.androidAudioCount],
    check: (context) => reportTracks(
      context.analysis.movie.audios.filter((track) => infoOf(context, track)?.kind !== "audio"),
      (count) => `${count} without data`,
      noDetail
    )
  };
  var audioLength = {
    id: "audio-length-zero",
    level: "error",
    title: "The length of a sound is written as zero",
    why: "The Android player does not load such a sound, but still waits for it: the animation never starts.",
    ask: "Export again with a current exporter, so that the length of the sound is written.",
    players: ["Android"],
    sources: [SOURCES.androidAudioLength, SOURCES.androidAudioCount],
    check: (context) => reportTracks(
      context.analysis.movie.audios.filter((track) => track.totalTime === 0 && isLoadedByAndroid(context, track)),
      (count) => `${count} with length 0`,
      noDetail
    )
  };
  function isLoadedByAndroid({ analysis }, { key }) {
    const start = analysis.movie.assets.get(key)?.subarray(0, 3).join();
    return start === "73,68,51" || start === "255,251,148";
  }
  var audioRange = {
    id: "audio-range",
    level: "warning",
    title: "A sound plays outside the animation",
    why: "A sound starts at its first frame and is stopped at its last one. Outside the animation, or with an end before the start, it is not heard or is cut off.",
    ask: "Let the sound start and end within the length of the animation.",
    check: ({ analysis: { movie } }) => reportTracks(
      movie.audios.filter(
        ({ startFrame, endFrame }) => startFrame < 0 || startFrame >= movie.frames || endFrame > movie.frames || endFrame <= startFrame
      ),
      (count) => `${count} outside frames 0 to ${movie.frames}`
    )
  };
  var audioFormat = {
    id: "audio-format",
    level: "warning",
    title: "Not every player recognises this sound",
    why: "iOS and SVGAPlayer-Web only take a sound that starts with an ID3 tag, Android also takes one other kind of MP3. Without the tag the animation is silent there.",
    ask: "Save the sound as MP3 with an ID3 tag (any title is enough).",
    players: ["iOS", "Android", "SVGAPlayer-Web"],
    sources: [SOURCES.iosAudioType, SOURCES.androidAudioType, SOURCES.webAudioType],
    check: (context) => reportTracks(
      context.analysis.movie.audios.filter((track) => {
        const info = infoOf(context, track);
        return info?.kind === "audio" && info.format !== "mp3-id3";
      }),
      (count) => `${count} without an ID3 tag`,
      noDetail
    )
  };
  var audioWebLite = {
    id: "audio-web-lite",
    level: "info",
    title: "SVGAPlayer-Web-Lite has trouble with sound",
    why: 'It never plays sound. The version on npm (svga 2.1.1) also tries to decode the sound as a picture and rejects the whole file; the later source code skips it when its name starts with "audio".',
    ask: "If you use that player: ask for a second file without sound.",
    players: ["SVGAPlayer-Web-Lite"],
    sources: [SOURCES.webLiteAudio],
    check: ({ analysis }) => {
      const count = [...analysis.assets.values()].filter(({ kind }) => kind === "audio").length;
      return count > 0 ? { message: `the file contains ${plural(count, "sound")}` } : null;
    }
  };
  var audioUnused = {
    id: "audio-unused",
    level: "warning",
    title: "A sound is in the file, but is never played",
    why: "Without an entry that says when it starts, no player plays it. It is only downloaded.",
    ask: "Export again with the sound on the timeline, or without it.",
    check: ({ analysis }) => {
      const played = new Set(analysis.movie.audios.map(({ key }) => key));
      const found = [...analysis.assets].filter(([key, { kind }]) => kind === "audio" && !played.has(key));
      if (found.length === 0) return null;
      return { message: `${plural(found.length, "sound")} never played`, items: found.map(([key]) => `"${label(key)}"`) };
    }
  };
  var AUDIO_RULES = [audioMissing, audioLength, audioRange, audioFormat, audioUnused, audioWebLite];

  // src/core/rules/file.ts
  var never = () => null;
  var FILE_RULES = [
    {
      id: "not-svga",
      level: "error",
      title: "This is not an SVGA file",
      why: "SVGA 2.x is zlib data, SVGA 1.x a zip archive. This file is neither, so no player opens it.",
      ask: "Send the file again. If it came from a server, look at what the server really answered.",
      check: never
    },
    {
      id: "file-damaged",
      level: "error",
      title: "The file is damaged",
      why: "It was cut off or changed after the export. Players reject it, or play only a part. The rest of this report covers what could still be read.",
      ask: "Send the file again, best inside a zip archive, and compare the file size on both sides.",
      check: never
    },
    {
      id: "file-too-large",
      level: "error",
      title: "The file unpacks to more than this tool reads",
      why: "Either something went wrong in the export, or the file was made to exhaust the memory of the reader.",
      ask: "Do not put this file into an app before you know why it is so large.",
      check: never
    }
  ];

  // src/core/rules/pictures.ts
  var SMALL_WASTE_BYTES = 64 * 1024;
  var levelOfWaste = (bytes) => bytes < SMALL_WASTE_BYTES ? "info" : "warning";
  var wouldDraw = (sprite) => sprite.frames.some((frame) => frame.alpha > 0 && frame.layout.width > 0 && frame.layout.height > 0);
  var describe = ({ key, info, decodedBytes }) => `"${label(key)}" ${info.width} x ${info.height}, ${formatBytes(decodedBytes)} in memory`;
  var byWeight = (a, b) => b.decodedBytes - a.decodedBytes;
  function reportPictures(found, message, level = "warning") {
    if (found.length === 0) return null;
    found.sort(byWeight);
    return { message, items: found.map(describe), pictures: found.map(({ key }) => key), level };
  }
  var totalMemory = (pictures) => pictures.reduce((sum, { decodedBytes }) => sum + decodedBytes, 0);
  var missingPicture = {
    id: "missing-picture",
    level: "error",
    title: "A sprite uses a picture that is not in the file",
    why: "The players skip it without an error, so a part of the animation is simply not there.",
    ask: "Export again with every picture included, or remove the empty layer.",
    check: ({ analysis }) => {
      const found = analysis.sprites.filter(
        ({ sprite, hasAsset, hasShapes }) => !hasAsset && !hasShapes && sprite.imageKey !== "" && !sprite.imageKey.endsWith(VECTOR_SUFFIX) && wouldDraw(sprite)
      );
      if (found.length === 0) return null;
      const keys = [...new Set(found.map(({ sprite }) => sprite.imageKey))];
      return {
        message: `${plural(found.length, "sprite")} without a picture`,
        items: keys.map((key) => `"${label(key)}"`),
        sprites: found.map(({ index }) => index)
      };
    }
  };
  var unreadablePicture = {
    id: "picture-unreadable",
    level: "error",
    title: "A picture is damaged or not a picture",
    why: "It cannot be decoded, or only a part of it. Some players then draw nothing for it; SVGAPlayer-Web-Lite rejects the whole file.",
    ask: "Export the picture again, as PNG.",
    sources: [SOURCES.webLiteAudio],
    check: ({ analysis }) => {
      const soundKeys = new Set(analysis.movie.audios.map(({ key }) => key));
      const found = [];
      for (const [key, info] of analysis.assets) {
        if (info.kind === "audio" || soundKeys.has(key)) continue;
        if (info.kind === "unknown") found.push(key);
        else if (info.truncated || info.width === 0 || info.height === 0) found.push(key);
      }
      if (found.length === 0) return null;
      const isUsed = analysis.sprites.some(({ sprite }) => found.includes(sprite.imageKey.replace(MATTE_SUFFIX, "")));
      return {
        message: `${plural(found.length, "picture")} cannot be read`,
        items: found.map((key) => `"${label(key)}" ${formatBytes(analysis.movie.assets.get(key)?.length ?? 0)}`),
        pictures: found,
        level: isUsed ? "error" : "warning"
      };
    }
  };
  var unusedPicture = {
    id: "picture-unused",
    level: "warning",
    title: "A picture is in the file, but no sprite uses it",
    why: "It is downloaded, and most players decode it into memory as well, for nothing.",
    ask: "Remove the unused pictures, unless your app fills them in by name.",
    check: ({ analysis }) => {
      const found = [...analysis.pictures.values()].filter(({ sprites }) => sprites.length === 0);
      const memory = totalMemory(found);
      return reportPictures(found, `${plural(found.length, "picture")} never used, ${formatBytes(memory)} in memory`, levelOfWaste(memory));
    }
  };
  var oversizedPicture = {
    id: "picture-oversized",
    level: "warning",
    title: "A picture is much larger than it is ever drawn",
    why: "Memory follows the size of the picture, not the size on screen. The extra pixels are never seen.",
    ask: "Export these pictures close to the size at which they are drawn.",
    check: ({ analysis, budgets }) => {
      const found = [...analysis.pictures.values()].filter((picture) => wasteOf(picture, budgets.maxOversize) >= SMALL_WASTE_BYTES).sort((a, b) => wasteOf(b, budgets.maxOversize) - wasteOf(a, budgets.maxOversize));
      if (found.length === 0) return null;
      const waste = found.reduce((sum, picture) => sum + wasteOf(picture, budgets.maxOversize), 0);
      return {
        message: `${plural(found.length, "picture")} more than ${formatNumber(budgets.maxOversize)}x too large, about ${formatBytes(waste)} of memory to save`,
        items: found.map((picture) => `${describe(picture)}, drawn at ${Math.ceil(picture.drawnWidth)} x ${Math.ceil(picture.drawnHeight)} at most`),
        pictures: found.map(({ key }) => key)
      };
    }
  };
  function wasteOf({ info, decodedBytes, drawnWidth, drawnHeight }, factor) {
    if (drawnWidth <= 0 || drawnHeight <= 0) return 0;
    const oversize = Math.min(info.width / drawnWidth, info.height / drawnHeight);
    return oversize > factor ? Math.round(decodedBytes * (1 - (factor / oversize) ** 2)) : 0;
  }
  var duplicatedPicture = {
    id: "picture-duplicated",
    level: "warning",
    title: "The same picture is stored more than once",
    why: "Each copy is downloaded and decoded separately. Sprites can share one picture.",
    ask: "Use one picture for all layers that show the same thing.",
    check: ({ analysis }) => {
      const groups = groupByContent([...analysis.pictures.values()]).filter((group) => group.length > 1);
      if (groups.length === 0) return null;
      const copies = groups.flatMap((group) => group.slice(1));
      return {
        message: `${plural(copies.length, "extra copy", "extra copies")}, ${formatBytes(totalMemory(copies))} of memory to save`,
        items: groups.map((group) => group.map(({ key }) => `"${label(key)}"`).join(" = ")),
        pictures: copies.map(({ key }) => key),
        level: levelOfWaste(totalMemory(copies))
      };
    }
  };
  function groupByContent(pictures) {
    const groups = /* @__PURE__ */ new Map();
    for (const picture of pictures) {
      const id = `${picture.bytes.length}:${hash(picture.bytes)}`;
      const group = groups.get(id);
      if (!group) groups.set(id, [picture]);
      else if (isSame(group[0].bytes, picture.bytes)) group.push(picture);
    }
    return [...groups.values()];
  }
  function hash(bytes) {
    let value = 2166136261;
    for (const byte of bytes) value = Math.imul(value ^ byte, 16777619);
    return value >>> 0;
  }
  function isSame(a, b) {
    return a.length === b.length && a.every((byte, i) => byte === b[i]);
  }
  var pictureSide = {
    id: "picture-side",
    level: "warning",
    title: "A picture is longer than phones are sure to accept",
    why: "OpenGL ES 3.0 only guarantees textures of up to 2048 pixels. Beyond that it depends on the phone whether the picture is drawn.",
    ask: "Keep the longest side of each picture within the limit, or split it.",
    sources: [SOURCES.textureSize],
    check: ({ analysis, budgets }) => {
      const found = [...analysis.pictures.values()].filter(({ info }) => Math.max(info.width, info.height) > budgets.maxPictureSide);
      return reportPictures(found, `${plural(found.length, "picture")} over ${budgets.maxPictureSide} pixels`);
    }
  };
  var memoryBudget = {
    id: "memory-budget",
    level: "error",
    title: "The pictures need too much memory",
    why: "A picture takes width x height x 4 bytes once it is decoded, however small the file is. Too much of it and the app stutters or is closed by the system.",
    ask: "Fewer or smaller pictures. The heaviest ones are listed first.",
    check: ({ analysis, budgets }) => {
      if (analysis.decodedBytes <= budgets.maxMemory) return null;
      const heaviest = [...analysis.pictures.values()].sort(byWeight).slice(0, 5);
      return {
        message: `${formatBytes(analysis.decodedBytes)} when decoded, the budget is ${formatBytes(budgets.maxMemory)}`,
        items: heaviest.map(describe),
        pictures: heaviest.map(({ key }) => key)
      };
    }
  };
  function isKnownToWebPlayer({ info, bytes }) {
    return info.format === "png" || info.format === "jpeg" && bytes[3] === 219;
  }
  var pictureFormat = {
    id: "picture-format",
    level: "warning",
    title: "A picture is in a format that not every player loads",
    why: "SVGAPlayer-Web only recognises PNG and some JPEG files; it never shows the others. The other players hand the data to the decoder of the system.",
    ask: "Use PNG if the file has to play everywhere.",
    players: ["SVGAPlayer-Web"],
    sources: [SOURCES.webPictureType],
    check: ({ analysis }) => {
      const found = [...analysis.pictures.values()].filter((picture) => !isKnownToWebPlayer(picture));
      if (found.length === 0) return null;
      return {
        message: `${plural(found.length, "picture")} in another format than PNG`,
        items: found.map(({ key, info }) => `"${label(key)}" ${info.format}`),
        pictures: found.map(({ key }) => key)
      };
    }
  };
  function iosKey(sprite) {
    return isMatte(sprite) ? sprite.imageKey : sprite.imageKey.replace(/(?<=[^/])\.[^./\s]+$/, "");
  }
  var dottedKey = {
    id: "picture-key-dot",
    level: "error",
    title: "A picture name contains a dot",
    why: "The iOS player cuts the name at the last dot before it looks the picture up, does not find it and draws nothing.",
    ask: "Rename the layers or pictures without dots.",
    players: ["iOS"],
    sources: [SOURCES.iosPictureKey],
    check: ({ analysis }) => {
      if (analysis.movie.container === "1.x") return null;
      const found = analysis.sprites.filter(({ sprite, picture }) => picture && iosKey(sprite) !== sprite.imageKey);
      if (found.length === 0) return null;
      return {
        message: `${plural(found.length, "sprite")} without a picture on iOS`,
        items: [...new Set(found.map(({ sprite }) => `"${label(sprite.imageKey)}"`))],
        sprites: found.map(({ index }) => index)
      };
    }
  };
  var PICTURE_RULES = [
    missingPicture,
    unreadablePicture,
    memoryBudget,
    oversizedPicture,
    duplicatedPicture,
    unusedPicture,
    pictureSide,
    pictureFormat,
    dottedKey
  ];

  // src/core/rules/movie.ts
  var DISPLAY_RATE = 60;
  var SLOWEST_FPS = 10;
  var noCanvas = {
    id: "canvas-empty",
    level: "error",
    title: "The canvas has no size",
    why: "Players scale the animation by the canvas size. With zero they draw nothing.",
    ask: "Export again with the size of the composition set.",
    check: ({ analysis: { movie } }) => movie.width > 0 && movie.height > 0 && Number.isFinite(movie.width * movie.height) ? null : { message: `canvas ${formatNumber(movie.width)} x ${formatNumber(movie.height)}` }
  };
  var nothingToPlay = {
    id: "nothing-to-play",
    level: "error",
    title: "There is nothing to play",
    why: "The file has no frames, no sprites, or no sprite ever draws anything inside the canvas.",
    ask: "Export again and open the result before sending it.",
    check: ({ analysis: { movie, sprites } }) => {
      if (movie.frames <= 0) return { message: "the file says it has no frames" };
      if (sprites.length === 0) return { message: "the file has no sprites" };
      return sprites.some(({ visibleFrames }) => visibleFrames > 0) ? null : { message: "no sprite is visible in any frame" };
    }
  };
  var noFps = {
    id: "fps-missing",
    level: "error",
    title: "The frame rate is zero",
    why: "The iOS player refuses to start, and the Android player divides by it.",
    ask: "Export again with a frame rate, usually 30.",
    players: ["iOS", "Android"],
    sources: [SOURCES.iosFps, SOURCES.androidFps],
    check: ({ analysis: { movie } }) => movie.fps > 0 ? null : { message: `${movie.fps} frames per second` }
  };
  var fpsRange = {
    id: "fps-range",
    level: "warning",
    title: "Unusual frame rate",
    why: "Below 10 frames per second motion looks broken. Above 60 most screens cannot show it, and the iOS timer gets an interval of zero.",
    ask: "Export at a rate between 10 and 60, usually 30.",
    sources: [SOURCES.formatFps, SOURCES.iosFps],
    check: ({ analysis: { movie } }) => movie.fps > 0 && (movie.fps < SLOWEST_FPS || movie.fps > DISPLAY_RATE) ? { message: `${movie.fps} frames per second` } : null
  };
  var fpsDivisor = {
    id: "fps-uneven",
    level: "warning",
    title: "iOS plays this frame rate at another speed",
    why: "The iOS player shows each frame for a whole number of screen refreshes (60 divided by the rate, rounded down). The format description only allows rates that divide 60.",
    ask: "Export at 10, 12, 15, 20, 30 or 60 frames per second.",
    players: ["iOS"],
    sources: [SOURCES.formatFps, SOURCES.iosFps],
    check: ({ analysis: { movie } }) => {
      if (movie.fps <= 0 || movie.fps > DISPLAY_RATE || DISPLAY_RATE % movie.fps === 0) return null;
      const iosRate = DISPLAY_RATE / Math.floor(DISPLAY_RATE / movie.fps);
      return { message: `${movie.fps} frames per second run at ${formatNumber(iosRate)} on iOS` };
    }
  };
  var framesShort = {
    id: "sprite-frames-short",
    level: "error",
    title: "A sprite has fewer frames than the animation",
    why: "Both web players read past the end and stop with an error. Android hides the sprite, iOS leaves it standing.",
    ask: "Export again; every layer must cover the whole length.",
    players: ["SVGAPlayer-Web", "SVGAPlayer-Web-Lite", "iOS"],
    sources: [SOURCES.webFrames, SOURCES.webLiteFrames],
    check: (context) => compareFrames(context, (frames, expected) => frames < expected)
  };
  var framesLong = {
    id: "sprite-frames-long",
    level: "info",
    title: "A sprite has more frames than the animation",
    why: "The extra frames are never shown. Often the length was changed by hand and the end is missing.",
    ask: "Check that the animation is not cut off at the end.",
    check: (context) => compareFrames(context, (frames, expected) => frames > expected)
  };
  function compareFrames({ analysis }, isWrong) {
    const expected = analysis.movie.frames;
    const found = analysis.sprites.filter(({ sprite }) => isWrong(sprite.frames.length, expected));
    if (found.length === 0) return null;
    return {
      message: `${plural(found.length, "sprite")}, the animation has ${plural(expected, "frame")}`,
      items: found.map(({ index, sprite }) => `sprite ${index} "${label(sprite.imageKey)}" has ${sprite.frames.length}`),
      sprites: found.map(({ index }) => index)
    };
  }
  function checkEmptyFrame(context, frame, loopHint) {
    const { analysis, preset } = context;
    if (analysis.movie.frames < 2 || analysis.sprites.length === 0 || drawnIn(analysis, frame) > 0) return null;
    const loops = LOOPING_PRESETS.has(preset);
    return { message: loops ? `nothing is drawn, ${loopHint}` : "nothing is drawn", level: loops ? "warning" : "info" };
  }
  var emptyFirstFrame = {
    id: "first-frame-empty",
    level: "info",
    title: "The first frame is empty",
    why: "Fine for something that flies in. Not fine for something that repeats, or where the first frame is used as a still picture.",
    ask: "If it repeats: start with the picture already there.",
    check: (context) => checkEmptyFrame(context, 0, "so it blinks each time it starts again")
  };
  var emptyLastFrame = {
    id: "last-frame-empty",
    level: "info",
    title: "The last frame is empty",
    why: "Fine for something that fades out. If it repeats it blinks, and a player that stops on the last frame shows nothing.",
    ask: "If it repeats: make the last frame lead into the first one.",
    check: (context) => checkEmptyFrame(context, context.analysis.movie.frames - 1, "so it blinks each time it ends")
  };
  var hiddenSprite = {
    id: "sprite-never-visible",
    level: "warning",
    title: "A sprite is never visible",
    why: "It is transparent, has no size or stays outside the canvas in every frame, but it is still loaded and checked for each frame.",
    ask: "Remove these layers.",
    check: ({ analysis }) => {
      const found = analysis.sprites.filter(
        ({ visibleFrames, picture, hasShapes, sprite }) => visibleFrames === 0 && (picture !== void 0 || hasShapes || sprite.imageKey === "")
      );
      if (found.length === 0 || found.length === analysis.sprites.length) return null;
      const isOnlyHidden = (picture) => picture.sprites.every((i) => analysis.sprites[i]?.visibleFrames === 0);
      const wasted = new Set(found.flatMap(({ picture }) => picture && isOnlyHidden(picture) ? [picture] : []));
      const bytes = [...wasted].reduce((sum, { decodedBytes }) => sum + decodedBytes, 0);
      return {
        message: `${plural(found.length, "sprite")} never visible${bytes > 0 ? `, ${formatBytes(bytes)} of memory only for them` : ""}`,
        items: found.map(({ index, sprite }) => `sprite ${index} "${label(sprite.imageKey)}"`),
        sprites: found.map(({ index }) => index),
        level: levelOfWaste(bytes)
      };
    }
  };
  var fileSizeBudget = {
    id: "file-size-budget",
    level: "warning",
    title: "The file is too large",
    why: "It has to be downloaded before the first frame can be shown.",
    ask: "Fewer or smaller pictures, a shorter sound, or sound at a lower bit rate.",
    check: ({ fileBytes, budgets }) => fileBytes > budgets.maxFileSize ? { message: `${formatBytes(fileBytes)}, the budget is ${formatBytes(budgets.maxFileSize)}` } : null
  };
  var drawnSpritesBudget = {
    id: "drawn-sprites-budget",
    level: "warning",
    title: "Too many sprites in one frame",
    why: "Each sprite is a separate drawing step in every frame. On a weak phone frames are dropped at this point.",
    ask: "Join layers that move together.",
    check: ({ analysis, budgets }) => {
      const peak = analysis.drawnPerFrame.reduce((most, count) => Math.max(most, count), 0);
      if (peak <= budgets.maxDrawnSprites) return null;
      return { message: `${peak} sprites in frame ${analysis.drawnPerFrame.indexOf(peak)}, the budget is ${budgets.maxDrawnSprites}` };
    }
  };
  var MOVIE_RULES = [
    noCanvas,
    nothingToPlay,
    noFps,
    fpsRange,
    fpsDivisor,
    framesShort,
    framesLong,
    emptyFirstFrame,
    emptyLastFrame,
    hiddenSprite,
    fileSizeBudget,
    drawnSpritesBudget
  ];

  // src/core/path.ts
  var ARGUMENT_COUNTS = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };
  var WIDELY_DRAWN = /* @__PURE__ */ new Set(["m", "l", "c", "q", "z"]);
  var NUMBER = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;
  function findPathProblems(d) {
    const commands = /* @__PURE__ */ new Set();
    let repeatedArguments = false;
    for (const [, letter = "", rest = ""] of d.matchAll(/([a-df-zA-DF-Z])([^a-df-zA-DF-Z]*)/g)) {
      const lower = letter.toLowerCase();
      if (!WIDELY_DRAWN.has(lower) && letter !== "h" && letter !== "v") commands.add(letter);
      const expected = ARGUMENT_COUNTS[lower];
      if (expected !== void 0 && (rest.match(NUMBER)?.length ?? 0) > expected) repeatedArguments = true;
    }
    return { commands, repeatedArguments };
  }

  // src/core/rules/players.ts
  var VISIBLE_DIFFERENCE = 1.5;
  var nameOf = ({ index, sprite }) => `sprite ${index} "${label(sprite.imageKey)}"`;
  function reportSprites(found, message, detail = () => "") {
    if (found.length === 0) return null;
    return { message, items: found.map((use) => nameOf(use) + detail(use)), sprites: found.map(({ index }) => index) };
  }
  var isVisible = (frame) => frame.alpha > 0 && frame.layout.width > 0 && frame.layout.height > 0;
  var oldFormat = {
    id: "format-1x",
    level: "warning",
    title: "The file uses the old 1.x format",
    why: "SVGAPlayer-Web-Lite and flutter_svga only read 2.x and fail on it.",
    ask: "Export as SVGA 2.0.",
    players: ["SVGAPlayer-Web-Lite", "flutter_svga"],
    sources: [SOURCES.webLiteVersion, SOURCES.flutterVersion],
    check: ({ analysis: { movie } }) => movie.container === "1.x" ? { message: movie.version ? `version ${label(movie.version)}` : "a zip archive" } : null
  };
  var matteSupport = {
    id: "matte-support",
    level: "warning",
    title: "Masks (mattes) are not drawn by every player",
    why: "SVGAPlayer-Web-Lite and flutter_svga ignore mattes and show the whole layer that should be cut. SVGAPlayer-Web cuts everything drawn so far, not only that layer.",
    ask: "If one of these players matters to you: cut the pictures themselves, or use a clip path in place of a matte.",
    players: ["SVGAPlayer-Web", "SVGAPlayer-Web-Lite", "flutter_svga"],
    sources: [SOURCES.flutterMatte, SOURCES.webMatte, SOURCES.webLitePlacement],
    check: ({ analysis }) => {
      const found = analysis.sprites.filter(({ sprite }) => sprite.matteKey !== "");
      return reportSprites(found, `${plural(found.length, "sprite")} cut by a matte`, ({ sprite }) => ` by "${label(sprite.matteKey)}"`);
    }
  };
  var matteMissing = {
    id: "matte-missing",
    level: "error",
    title: "A sprite is cut by a mask that is not there",
    why: "The mask layer has to exist and to come before the sprites it cuts. Without it iOS does not draw the sprite, SVGAPlayer-Web stops with an error and Android draws it uncut.",
    ask: "Export again with the mask layer included.",
    players: ["iOS", "Android", "SVGAPlayer-Web"],
    sources: [SOURCES.formatMatte, SOURCES.iosMatte, SOURCES.androidMatte, SOURCES.webMatte],
    check: ({ analysis }) => {
      const mattes = /* @__PURE__ */ new Set();
      const found = [];
      for (const use of analysis.sprites) {
        if (isMatte(use.sprite)) mattes.add(use.sprite.imageKey);
        else if (use.sprite.matteKey !== "" && !mattes.has(use.sprite.matteKey)) found.push(use);
      }
      return reportSprites(found, `${plural(found.length, "sprite")} without the mask`, ({ sprite }) => ` needs "${label(sprite.matteKey)}"`);
    }
  };
  var matteOrder = {
    id: "matte-order",
    level: "warning",
    title: "The mask layers do not come first",
    why: "Android and SVGAPlayer-Web only look at the first sprite to decide whether a file has masks. Here it is not a mask, so they draw the masks as normal pictures.",
    ask: "Put the mask layers at the bottom of the layer list, before everything else.",
    players: ["Android", "SVGAPlayer-Web"],
    sources: [SOURCES.androidMatte, SOURCES.webMatteOrder],
    check: ({ analysis: { sprites } }) => {
      const first = sprites.findIndex(({ sprite }) => isMatte(sprite));
      return first > 0 ? { message: `the first mask is sprite ${first}`, sprites: [first] } : null;
    }
  };
  var pathSyntax = {
    id: "path-syntax",
    level: "warning",
    title: "A path uses commands that players skip",
    why: "The players read paths with small readers of their own. Arcs (A) and T are drawn by none of them, smooth curves (S) not by Android and iOS, H and V in capitals go wrong on Android, and several points after one letter lose all but the first.",
    ask: "Convert the shapes to plain curves: only M, L, C, Q and Z, one letter for each point.",
    players: ["Android", "iOS", "SVGAPlayer-Web", "SVGAPlayer-Web-Lite", "flutter_svga"],
    sources: [SOURCES.androidPath, SOURCES.iosPath, SOURCES.webPath, SOURCES.webLitePath, SOURCES.flutterPath],
    check: ({ analysis }) => {
      const problems = /* @__PURE__ */ new Map();
      for (const use of analysis.sprites) {
        const problem = describePathProblems(use);
        if (problem) problems.set(use, problem);
      }
      const message = `${plural(problems.size, "sprite")} with paths that may be drawn wrong`;
      return reportSprites([...problems.keys()], message, (use) => `: ${problems.get(use) ?? ""}`);
    }
  };
  function describePathProblems({ sprite }) {
    const paths2 = /* @__PURE__ */ new Set();
    for (const { clipPath, shapes } of sprite.frames) {
      if (clipPath) paths2.add(clipPath);
      for (const { geometry } of shapes) if (geometry.type === "path") paths2.add(geometry.d);
    }
    const commands = /* @__PURE__ */ new Set();
    let repeated = false;
    for (const path of paths2) {
      const problems = findPathProblems(path);
      problems.commands.forEach((command) => commands.add(command));
      repeated ||= problems.repeatedArguments;
    }
    const parts = commands.size > 0 ? [`commands ${[...commands].sort().join(" ")}`] : [];
    if (repeated) parts.push("several points after one letter");
    return parts.join(", ");
  }
  var layoutOffset = {
    id: "layout-offset",
    level: "warning",
    title: "A sprite is placed by its layout, which only iOS follows",
    why: "iOS adds the x and y of the layout to the position. The other players ignore them, so the sprite sits in another place.",
    ask: "Export again with the position in the transform. Exporters normally write a layout that starts at 0, 0.",
    players: ["iOS", "Android", "SVGAPlayer-Web", "SVGAPlayer-Web-Lite", "flutter_svga"],
    sources: [SOURCES.iosPlacement, SOURCES.androidPlacement, SOURCES.webLitePlacement, SOURCES.flutterPlacement],
    check: ({ analysis }) => {
      const found = analysis.sprites.filter(
        ({ sprite }) => sprite.frames.some((frame) => isVisible(frame) && Math.hypot(frame.layout.x, frame.layout.y) > VISIBLE_DIFFERENCE)
      );
      return reportSprites(found, `${plural(found.length, "sprite")} placed differently`);
    }
  };
  function fittingGap({ picture }, { layout, transform }) {
    if (!picture || picture.info.width === 0 || picture.info.height === 0) return 0;
    const { width, height } = picture.info;
    const fit = Math.min(layout.width / width, layout.height / height);
    const scale = transform ? Math.max(Math.hypot(transform.a, transform.b), Math.hypot(transform.c, transform.d)) : 1;
    return Math.max(layout.width - width * fit, layout.height - height * fit) * scale;
  }
  var pictureRatio = {
    id: "picture-ratio",
    level: "warning",
    title: "A picture is stretched, but not on iOS",
    why: "The picture and its box have different proportions. iOS keeps the proportions and leaves a gap, the other players stretch the picture to fill the box.",
    ask: "Export the picture with the proportions of its layer.",
    players: ["iOS"],
    sources: [SOURCES.iosAspect, SOURCES.androidPlacement],
    check: ({ analysis }) => {
      const found = analysis.sprites.filter(
        (use) => use.sprite.frames.some((frame) => isVisible(frame) && fittingGap(use, frame) > VISIBLE_DIFFERENCE)
      );
      return reportSprites(found, `${plural(found.length, "sprite")} with other proportions than the picture`);
    }
  };
  var pictureScaled = {
    id: "picture-scaled",
    level: "info",
    title: "SVGAPlayer-Web draws some pictures at another size",
    why: "That player draws each picture in its own size and ignores the size in the layout. The others scale it. Making pictures smaller to save memory is good practice, but shows there.",
    ask: "Only if you use SVGAPlayer-Web: ask for pictures in the exact size of their layers.",
    players: ["SVGAPlayer-Web"],
    sources: [SOURCES.webPictureSize],
    check: ({ analysis }) => {
      const found = analysis.sprites.filter(
        ({ sprite, picture }) => sprite.frames.some(
          (frame) => picture !== void 0 && isVisible(frame) && Math.max(Math.abs(picture.info.width - frame.layout.width), Math.abs(picture.info.height - frame.layout.height)) > VISIBLE_DIFFERENCE
        )
      );
      return reportSprites(found, `${plural(found.length, "sprite")} with a picture that is not the size of its box`);
    }
  };
  var zeroScale = {
    id: "zero-scale",
    level: "warning",
    title: "A turned or flattened sprite looks different per player",
    why: "At a quarter turn, or squeezed flat, a scale value is exactly zero. SVGAPlayer-Web reads zero as 1, and so does Android when the file leaves the zero out. For these frames the sprite is skewed or jumps.",
    ask: "Avoid the exact quarter turn or zero width: 89.9 degrees or 0.1 percent looks the same.",
    players: ["SVGAPlayer-Web", "Android"],
    sources: [SOURCES.webScale, SOURCES.androidScale],
    check: ({ analysis }) => {
      const firstFrame = /* @__PURE__ */ new Map();
      for (const use of analysis.sprites) {
        const at = use.sprite.frames.findIndex(hasZeroScale);
        if (at >= 0) firstFrame.set(use, at);
      }
      const message = `${plural(firstFrame.size, "sprite")} with a scale of exactly zero`;
      return reportSprites([...firstFrame.keys()], message, (use) => ` from frame ${formatNumber(firstFrame.get(use) ?? 0)}`);
    }
  };
  function hasZeroScale(frame) {
    return isVisible(frame) && frame.transform !== null && (frame.transform.a === 0 || frame.transform.d === 0);
  }
  var emptyKey = {
    id: "sprite-key-empty",
    level: "warning",
    title: "A sprite has no name",
    why: "flutter_svga skips every sprite without an image key, also when it draws shapes and needs no picture.",
    ask: "Export again with a current exporter, or give the layer a name.",
    players: ["flutter_svga"],
    sources: [SOURCES.flutterEmptyKey],
    check: ({ analysis }) => {
      const found = analysis.sprites.filter(({ sprite, visibleFrames }) => sprite.imageKey === "" && visibleFrames > 0);
      return reportSprites(found, `${plural(found.length, "visible sprite")} without an image key`);
    }
  };
  var PLAYER_RULES = [
    oldFormat,
    matteMissing,
    matteOrder,
    matteSupport,
    pathSyntax,
    layoutOffset,
    pictureRatio,
    zeroScale,
    emptyKey,
    pictureScaled
  ];

  // src/core/rules/index.ts
  var RULES = [...MOVIE_RULES, ...PICTURE_RULES, ...AUDIO_RULES, ...PLAYER_RULES];
  var ALL_RULES = [...FILE_RULES, ...RULES];

  // src/core/inspect.ts
  function inspectDetailed(bytes, options = {}) {
    const preset = options.preset ?? "default";
    const budgets = { ...PRESETS[preset], ...options.budgets };
    const { movie, damage } = openSvga(bytes, { ...DEFAULT_LIMITS, ...options.limits });
    const analysis = movie && analyse(movie);
    const findings = damage ? [describeDamage(damage)] : [];
    if (analysis) findings.push(...runRules({ analysis, budgets, preset, fileBytes: bytes.length }));
    const kept = applySettings(findings, options.rules ?? {});
    const facts = analysis && collectFacts(analysis, bytes.length);
    return { report: { verdict: verdictOf(kept), preset, budgets, facts, findings: kept }, analysis };
  }
  function describeDamage({ rule: id, message }) {
    const rule = FILE_RULES.find((candidate) => candidate.id === id);
    if (!rule) throw new Error(`no rule is called ${id}`);
    return describe2(rule, { message });
  }
  function runRules(context) {
    return RULES.flatMap((rule) => {
      const hit = rule.check(context);
      return hit ? [describe2(rule, hit)] : [];
    });
  }
  function describe2(rule, hit) {
    return {
      rule: rule.id,
      level: hit.level ?? rule.level,
      title: rule.title,
      message: hit.message,
      why: rule.why,
      ask: rule.ask,
      items: hit.items ?? [],
      sprites: hit.sprites ?? [],
      pictures: hit.pictures ?? [],
      players: rule.players ?? [],
      sources: rule.sources ?? []
    };
  }
  var LEVEL_ORDER = { error: 0, warning: 1, info: 2 };
  function applySettings(findings, settings) {
    return findings.flatMap((finding) => {
      const setting = Object.hasOwn(settings, finding.rule) ? settings[finding.rule] : void 0;
      if (setting === "off") return [];
      return [setting ? { ...finding, level: setting } : finding];
    }).sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);
  }
  function verdictOf(findings) {
    if (findings.some(({ level }) => level === "error")) return "error";
    return findings.some(({ level }) => level === "warning") ? "warning" : "ok";
  }

  // src/web/dom.ts
  function element(tag, attributes = {}, ...children) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    node.append(...children.filter((child) => Boolean(child)));
    return node;
  }
  function byId(id, type) {
    const node = document.getElementById(id);
    if (!(node instanceof type)) throw new Error(`#${id} is missing in the page`);
    return node;
  }

  // src/web/report-view.ts
  var LEVEL_NAMES = { error: "Error", warning: "Warning", info: "Note" };
  var SPRITES_PER_PAGE = 200;
  function describeVerdict({ findings, facts }) {
    const count = (level) => findings.filter((finding) => finding.level === level).length;
    const [errors, warnings] = [count("error"), count("warning")];
    if (errors + warnings === 0) return facts ? "No problems found" : "Nothing could be read";
    const parts = [errors > 0 && plural(errors, "error"), warnings > 0 && plural(warnings, "warning")];
    return parts.filter(Boolean).join(", ");
  }
  function buildFindings(findings, actions2) {
    return findings.map((finding) => {
      const row = element(
        "li",
        { class: `finding ${finding.level}` },
        element("h3", {}, element("span", { class: "level" }, LEVEL_NAMES[finding.level]), ` ${finding.title}`),
        element("p", { class: "message" }, finding.message.charAt(0).toUpperCase() + finding.message.slice(1)),
        element("p", {}, finding.ask),
        buildDetails(finding)
      );
      if (finding.sprites.length > 0) previewOnHover(row, finding.sprites, actions2);
      return row;
    });
  }
  function buildDetails({ why, items, players, sources, rule }) {
    return element(
      "details",
      {},
      element("summary", {}, "Why, and where"),
      element("p", {}, why),
      players.length > 0 && element("p", {}, `Players concerned: ${players.join(", ")}.`),
      items.length > 0 && element("ul", { class: "items" }, ...items.map((item) => element("li", {}, item))),
      sources.length > 0 && element(
        "p",
        {},
        "Based on ",
        ...sources.flatMap((url, i) => [i > 0 && ", ", element("a", { href: url, rel: "noreferrer", target: "_blank" }, nameOfSource(url))]),
        "."
      ),
      element("p", { class: "rule" }, `Rule: ${rule}`)
    );
  }
  function nameOfSource(url) {
    const { pathname, hash: hash2 } = new URL(url);
    const file = pathname.slice(pathname.lastIndexOf("/") + 1);
    return hash2 ? `${file}, line ${hash2.slice(2)}` : file;
  }
  function previewOnHover(row, sprites, { preview }) {
    row.addEventListener("pointerenter", () => preview(sprites));
    row.addEventListener("pointerleave", () => preview([]));
  }
  function buildFacts(facts) {
    const screens = phoneScreens(facts.decodedBytes);
    const used = facts.pictures.length > 0 ? ` in ${plural(facts.pictures.length, "picture")}` : "";
    const rows = [
      ["Canvas", `${formatNumber(facts.width)} x ${formatNumber(facts.height)}`],
      ["Length", `${formatNumber(facts.seconds, 2)} s, ${plural(facts.frames, "frame")} at ${facts.fps} per second`],
      ["File", formatBytes(facts.fileBytes)],
      ["Memory", `${formatBytes(facts.decodedBytes)}${used}${screens >= 1 ? `, as much as ${formatNumber(screens)} full phone screens` : ""}`],
      ["Sprites", `${facts.sprites}, at most ${facts.busiestFrame.sprites} at once (frame ${facts.busiestFrame.frame})`],
      ["Sound", facts.audio.length === 0 ? "none" : facts.audio.map(({ startFrame, endFrame, bytes }) => `frames ${startFrame} to ${endFrame}, ${formatBytes(bytes)}`).join("; ")],
      ["Masks", facts.mattes.cutSprites === 0 ? "none" : `${plural(facts.mattes.cutSprites, "sprite")} cut by ${plural(facts.mattes.layers, "matte")}`],
      ["Vector shapes", facts.spritesWithShapes === 0 ? "none" : `in ${plural(facts.spritesWithShapes, "sprite")}`],
      ["Format", `SVGA ${label(facts.version) || facts.container}`]
    ];
    return rows.flatMap(([name, value]) => [element("dt", {}, name), element("dd", {}, value)]);
  }
  function fillSprites(list, { sprites, movie }, actions2) {
    const weight = ({ picture }) => picture?.decodedBytes ?? 0;
    const sorted = [...sprites].sort((a, b) => weight(b) - weight(a) || a.index - b.index);
    const showMore = (from) => {
      list.append(...sorted.slice(from, from + SPRITES_PER_PAGE).map((use) => buildSprite(use, movie.frames, actions2)));
      const left = sorted.length - from - SPRITES_PER_PAGE;
      if (left <= 0) return;
      const button = element("button", { type: "button", class: "more" }, `Show ${Math.min(left, SPRITES_PER_PAGE)} more of ${left}`);
      const item = element("li", {}, button);
      button.addEventListener("click", () => {
        item.remove();
        showMore(from + SPRITES_PER_PAGE);
      });
      list.append(item);
    };
    list.replaceChildren();
    showMore(0);
  }
  function buildSprite(use, frames, actions2) {
    const { index, sprite, picture, visibleFrames, firstVisibleFrame, lastVisibleFrame, hasAsset, hasShapes } = use;
    const contents = picture ? `${picture.info.width} x ${picture.info.height}${picture.sprites.length > 1 ? `, shared by ${picture.sprites.length}` : ""}` : hasShapes ? "vector shapes" : hasAsset ? "picture cannot be read" : "picture is missing";
    const isDrawable = picture !== void 0 || hasShapes;
    const when = !isDrawable ? "" : visibleFrames === 0 ? "never visible" : `${plural(visibleFrames, "frame")} from ${firstVisibleFrame}`;
    const life = element("span", { class: "life", "aria-hidden": "true" }, element("span"));
    const bar = life.firstElementChild;
    bar.hidden = visibleFrames === 0;
    bar.style.marginLeft = `${firstVisibleFrame / frames * 100}%`;
    bar.style.width = `${(lastVisibleFrame - firstVisibleFrame + 1) / frames * 100}%`;
    const button = element(
      "button",
      { type: "button", "aria-pressed": "false", "data-sprite": String(index) },
      element("span", { class: "name" }, label(sprite.imageKey) || `sprite ${index}`),
      element("span", { class: "memory" }, picture ? formatBytes(picture.decodedBytes) : ""),
      element("span", { class: "contents" }, contents),
      element("span", { class: "when" }, when),
      life
    );
    button.addEventListener("pointerenter", () => actions2.preview([index]));
    button.addEventListener("pointerleave", () => actions2.preview([]));
    button.addEventListener("focus", () => actions2.preview([index]));
    button.addEventListener("blur", () => actions2.preview([]));
    button.addEventListener("click", () => actions2.pin([index]));
    return element("li", {}, button);
  }
  function writeMessage(file, report) {
    const { facts, findings } = report;
    const lines = [file];
    if (facts) {
      lines.push(
        `${formatNumber(facts.width)} x ${formatNumber(facts.height)}, ${formatNumber(facts.seconds)} s, file ${formatBytes(facts.fileBytes)}, pictures in memory ${formatBytes(facts.decodedBytes)}`
      );
    }
    for (const { level, title, message, ask, items } of findings) {
      if (level === "info") continue;
      lines.push("", `${LEVEL_NAMES[level]}: ${title}`, message, ...items.slice(0, 5).map((item) => `- ${item}`), ask);
    }
    return lines.join("\n");
  }

  // src/web/render.ts
  var paths = /* @__PURE__ */ new Map();
  function drawFrame(target, scene, at, scale) {
    const { sprites } = scene.movie;
    const mattes = new Map(sprites.filter(isMatte).map((sprite) => [sprite.imageKey, sprite]));
    prepare(target, scale);
    for (let i = 0; i < sprites.length; ) {
      const sprite = sprites[i];
      const matte = mattes.get(sprite.matteKey);
      if (isMatte(sprite)) i++;
      else if (!matte) {
        drawSprite(target, sprite, at, scene);
        i++;
      } else {
        const end = endOfGroup(sprites, i);
        drawThroughMatte(target, sprites.slice(i, end), matte, at, scene, scale);
        i = end;
      }
    }
  }
  function endOfGroup(sprites, start) {
    let end = start + 1;
    while (end < sprites.length && sprites[end].matteKey === sprites[start].matteKey && !isMatte(sprites[end])) end++;
    return end;
  }
  function drawThroughMatte(target, group, matte, at, scene, scale) {
    const [content, mask] = scene.layers;
    prepare(content, scale);
    for (const sprite of group) drawSprite(content, sprite, at, scene);
    prepare(mask, scale);
    drawSprite(mask, matte, at, scene);
    stamp(content, mask, "destination-in");
    stamp(target, content, "source-over");
  }
  function prepare(context, scale) {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, context.canvas.width, context.canvas.height);
    context.setTransform(scale, 0, 0, scale, 0, 0);
  }
  function stamp(target, source, operation) {
    target.save();
    target.setTransform(1, 0, 0, 1, 0, 0);
    target.globalCompositeOperation = operation;
    target.drawImage(source.canvas, 0, 0);
    target.restore();
  }
  function drawSprite(context, sprite, at, { bitmaps }) {
    const frame = sprite.frames[at];
    if (!frame || frame.alpha <= 0) return;
    context.save();
    context.globalAlpha = Math.min(1, frame.alpha);
    applyTransform(context, frame.transform);
    if (frame.clipPath) context.clip(pathOf(frame.clipPath));
    const bitmap = bitmaps.get(pictureKey(sprite)) ?? bitmaps.get(sprite.imageKey);
    const { width, height } = frame.layout;
    if (bitmap && width > 0 && height > 0) context.drawImage(bitmap, 0, 0, width, height);
    for (const shape of frame.shapes) drawShape(context, shape);
    context.restore();
  }
  function applyTransform(context, transform) {
    if (transform) context.transform(transform.a, transform.b, transform.c, transform.d, transform.tx, transform.ty);
  }
  function pathOf(d) {
    let path = paths.get(d);
    if (!path) paths.set(d, path = new Path2D(d));
    return path;
  }
  function forgetPaths() {
    paths.clear();
  }
  function outlineOf({ geometry }) {
    if (geometry.type === "keep") return void 0;
    if (geometry.type === "path") return pathOf(geometry.d);
    const path = new Path2D();
    if (geometry.type === "ellipse") {
      path.ellipse(geometry.x, geometry.y, Math.abs(geometry.radiusX), Math.abs(geometry.radiusY), 0, 0, Math.PI * 2);
    } else {
      path.roundRect(geometry.x, geometry.y, geometry.width, geometry.height, Math.max(0, geometry.cornerRadius));
    }
    return path;
  }
  function drawShape(context, shape) {
    const { style } = shape;
    const outline = outlineOf(shape);
    if (!style || !outline) return;
    context.save();
    applyTransform(context, shape.transform);
    if (style.fill) {
      context.fillStyle = cssColor(style.fill);
      context.fill(outline);
    }
    if (style.stroke && style.strokeWidth > 0) {
      context.strokeStyle = cssColor(style.stroke);
      context.lineWidth = style.strokeWidth;
      context.lineCap = style.lineCap;
      context.lineJoin = style.lineJoin;
      if (style.miterLimit > 0) context.miterLimit = style.miterLimit;
      const [dash, gap, offset] = style.dash;
      if (dash > 0 || gap > 0) {
        context.setLineDash([Math.max(1, dash), Math.max(0.1, gap)]);
        context.lineDashOffset = offset;
      }
      context.stroke(outline);
    }
    context.restore();
  }
  function cssColor([red, green, blue, alpha]) {
    const scale = Math.max(red, green, blue) > 1 ? 1 : 255;
    const [r, g, b] = [red, green, blue].map((value) => Math.round(value * scale));
    return `rgba(${r}, ${g}, ${b}, ${alpha > 1 ? alpha / 255 : alpha})`;
  }
  function drawOutline(context, points, scale, color) {
    const trace = (width, style) => {
      context.beginPath();
      for (const [x, y] of points) context.lineTo(x * scale, y * scale);
      context.closePath();
      context.lineWidth = width;
      context.strokeStyle = style;
      context.stroke();
    };
    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.lineJoin = "round";
    trace(5, "rgba(0, 0, 0, 0.7)");
    trace(2, color);
    context.restore();
  }

  // src/web/sound.ts
  var Sound = class {
    context = null;
    tracks = [];
    movie = null;
    loading = 0;
    isOn = false;
    load(movie) {
      this.stop();
      this.movie = movie;
      this.tracks = [];
      this.loading++;
      if (this.isOn) void this.prepare();
    }
    async turn(on) {
      this.isOn = on;
      if (!on) return this.stop();
      if (this.tracks.length === 0) await this.prepare();
      await this.context?.resume();
    }
    /** Called for every frame that is shown. */
    follow(frame, isPlaying) {
      for (const loaded of this.tracks) {
        const { startFrame, endFrame } = loaded.track;
        const isWanted = this.isOn && isPlaying && frame >= startFrame && frame < endFrame;
        if (isWanted && !loaded.source) this.start(loaded, frame - startFrame);
        else if (!isWanted && loaded.source) stopTrack(loaded);
      }
    }
    stop() {
      this.tracks.forEach(stopTrack);
    }
    async prepare() {
      const { movie } = this;
      if (!movie || movie.audios.length === 0) return;
      const turn = this.loading;
      const context = this.context ??= new AudioContext();
      const tracks = await Promise.all(movie.audios.map((track) => decode(context, track, movie.assets.get(track.key))));
      if (turn === this.loading) this.tracks = tracks.filter((track) => track !== null);
    }
    start(loaded, framesLate) {
      const { context, movie } = this;
      if (!context || !movie || movie.fps <= 0) return;
      const offset = Math.max(0, loaded.track.startTime / 1e3 + framesLate / movie.fps);
      const source = context.createBufferSource();
      source.buffer = loaded.sound;
      source.connect(context.destination);
      source.start(0, offset);
      loaded.source = source;
    }
  };
  function stopTrack(loaded) {
    loaded.source?.stop();
    loaded.source = null;
  }
  async function decode(context, track, bytes) {
    if (!bytes) return null;
    try {
      return { track, sound: await context.decodeAudioData(bytes.slice().buffer), source: null };
    } catch {
      return null;
    }
  }

  // src/web/stage.ts
  var OUTLINE_COLOR = "#ffe08a";
  var Stage = class {
    constructor(canvas, area, onChange) {
      this.canvas = canvas;
      this.area = area;
      this.onChange = onChange;
      this.context = contextOf(canvas);
      new ResizeObserver(() => this.fit()).observe(area);
    }
    canvas;
    area;
    onChange;
    sound = new Sound();
    frame = 0;
    isPlaying = false;
    scene = null;
    outlined = [];
    startedAt = 0;
    request = 0;
    context;
    get movie() {
      return this.scene?.movie ?? null;
    }
    get canPlay() {
      return this.scene !== null && this.scene.movie.fps > 0 && this.scene.movie.frames > 1;
    }
    show(movie, bitmaps) {
      this.clear();
      this.scene = { movie, bitmaps, layers: [contextOf(document.createElement("canvas")), contextOf(document.createElement("canvas"))] };
      this.sound.load(movie);
      this.fit();
    }
    clear() {
      this.pause();
      this.frame = 0;
      this.outlined = [];
      for (const bitmap of this.scene?.bitmaps.values() ?? []) if (bitmap instanceof ImageBitmap) bitmap.close();
      this.scene = null;
      forgetPaths();
    }
    play() {
      if (!this.canPlay || this.isPlaying) return;
      this.isPlaying = true;
      this.restartClock();
      this.request = requestAnimationFrame(this.tick);
      this.onChange();
    }
    pause() {
      this.isPlaying = false;
      cancelAnimationFrame(this.request);
      this.sound.stop();
      this.onChange();
    }
    /** Goes to a frame. While playing it plays on from there. */
    seek(frame) {
      const last = Math.max(0, (this.movie?.frames ?? 1) - 1);
      this.frame = Math.min(last, Math.max(0, frame));
      this.sound.stop();
      this.restartClock();
      this.draw();
    }
    step(by) {
      this.pause();
      const frames = this.movie?.frames ?? 1;
      this.seek((this.frame + by + frames) % frames);
    }
    outline(sprites) {
      this.outlined = sprites;
      this.draw();
    }
    tick = (now) => {
      const { movie } = this;
      if (!this.isPlaying || !movie) return;
      const elapsed = Math.max(0, Math.floor((now - this.startedAt) / 1e3 * movie.fps));
      const next = elapsed % movie.frames;
      if (next !== this.frame) {
        if (next < this.frame) this.sound.stop();
        this.frame = next;
        this.draw();
      }
      this.sound.follow(this.frame, true);
      this.request = requestAnimationFrame(this.tick);
    };
    restartClock() {
      if (this.movie && this.movie.fps > 0) this.startedAt = performance.now() - this.frame / this.movie.fps * 1e3;
    }
    /** Gives the canvas the largest size that fits, with one canvas pixel per screen pixel. */
    fit() {
      const { movie, area, canvas } = this;
      if (!movie || !(movie.width > 0) || !(movie.height > 0)) return;
      const ratio = Math.min(area.clientWidth / movie.width, area.clientHeight / movie.height);
      const [width, height] = [Math.max(1, movie.width * ratio), Math.max(1, movie.height * ratio)];
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      for (const target of [canvas, ...this.scene?.layers.map((layer) => layer.canvas) ?? []]) {
        target.width = Math.round(width * devicePixelRatio);
        target.height = Math.round(height * devicePixelRatio);
      }
      this.draw();
    }
    draw() {
      const { scene, context } = this;
      if (!scene) return;
      const scale = this.canvas.width / scene.movie.width;
      drawFrame(context, scene, this.frame, scale);
      for (const index of this.outlined) {
        const frame = scene.movie.sprites[index]?.frames[this.frame];
        if (frame && frame.alpha > 0) drawOutline(context, corners(frame), scale, OUTLINE_COLOR);
      }
      this.onChange();
    }
  };
  function contextOf(canvas) {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser has no 2D canvas.");
    return context;
  }
  async function decodePictures(movie, keys) {
    const bitmaps = /* @__PURE__ */ new Map();
    await Promise.all(
      [...keys].map(async (key) => {
        const bytes = movie.assets.get(key);
        if (!bytes) return;
        try {
          bitmaps.set(key, await createImageBitmap(new Blob([bytes.slice()])));
        } catch {
        }
      })
    );
    return bitmaps;
  }

  // src/web/timeline.ts
  var COLORS = { bar: "#4f7a70", busy: "#ffad5c", sound: "#8ec5e8", empty: "#5d3a35" };
  var SOUND_HEIGHT = 5;
  function drawTimeline(canvas, { movie, drawnPerFrame }, maxDrawnSprites) {
    const context = canvas.getContext("2d");
    if (!context) return;
    const width = canvas.width = Math.round(canvas.clientWidth * devicePixelRatio);
    const height = canvas.height = Math.round(canvas.clientHeight * devicePixelRatio);
    const frames = Math.max(1, movie.frames);
    const soundSpace = movie.audios.length > 0 ? (SOUND_HEIGHT + 3) * devicePixelRatio : 0;
    const space = height - soundSpace;
    const peak = drawnPerFrame.reduce((most, count) => Math.max(most, count), 1);
    const columns = Math.min(frames, width);
    const gap = width / columns > 4 * devicePixelRatio ? devicePixelRatio : 0;
    for (let column = 0; column < columns; column++) {
      const count = highestIn(drawnPerFrame, Math.floor(column * frames / columns), Math.floor((column + 1) * frames / columns));
      const bar = count === 0 ? 3 * devicePixelRatio : Math.max(devicePixelRatio * 2, count / peak * (space - 4 * devicePixelRatio));
      context.fillStyle = count === 0 ? COLORS.empty : count > maxDrawnSprites ? COLORS.busy : COLORS.bar;
      const left = column * width / columns;
      context.fillRect(left, space - bar, width / columns - gap + (gap ? 0 : 0.5), bar);
    }
    context.fillStyle = COLORS.sound;
    for (const { startFrame, endFrame } of movie.audios) {
      const [left, right] = [startFrame, endFrame].map((frame) => Math.min(frames, Math.max(0, frame)) / frames * width);
      context.fillRect(left ?? 0, height - SOUND_HEIGHT * devicePixelRatio, Math.max(2, (right ?? 0) - (left ?? 0)), SOUND_HEIGHT * devicePixelRatio);
    }
  }
  function highestIn(counts, from, to) {
    let highest = 0;
    for (let i = from; i < Math.min(counts.length, Math.max(to, from + 1)); i++) highest = Math.max(highest, counts[i]);
    return highest;
  }

  // src/web/main.ts
  var SAFE_MEMORY = 600 * 1024 * 1024;
  var BACKGROUNDS = ["dark", "light", "checker"];
  var ui = {
    body: document.body,
    fileInput: byId("file", HTMLInputElement),
    openButtons: document.querySelectorAll(".open"),
    status: byId("status", HTMLElement),
    fileName: byId("file-name", HTMLElement),
    area: byId("area", HTMLElement),
    canvas: byId("canvas", HTMLCanvasElement),
    notice: byId("notice", HTMLElement),
    playAnyway: byId("play-anyway", HTMLButtonElement),
    strip: byId("strip", HTMLCanvasElement),
    scrubber: byId("scrubber", HTMLInputElement),
    position: byId("position", HTMLElement),
    play: byId("play", HTMLButtonElement),
    back: byId("back", HTMLButtonElement),
    forward: byId("forward", HTMLButtonElement),
    sound: byId("sound", HTMLButtonElement),
    backgrounds: document.querySelectorAll("input[name=background]"),
    preset: byId("preset", HTMLSelectElement),
    verdict: byId("verdict", HTMLElement),
    copy: byId("copy", HTMLButtonElement),
    findings: byId("findings", HTMLElement),
    facts: byId("facts", HTMLElement),
    sprites: byId("sprites", HTMLElement)
  };
  var current = null;
  var pinned = [];
  var opening = 0;
  var stage = new Stage(ui.canvas, ui.area, showPosition);
  var actions = {
    preview: (sprites) => stage.outline(sprites.length > 0 ? sprites : pinned),
    pin: ([sprite]) => {
      pinned = sprite === void 0 || pinned[0] === sprite ? [] : [sprite];
      for (const button of ui.sprites.querySelectorAll("button[data-sprite]")) {
        button.setAttribute("aria-pressed", String(Number(button.dataset["sprite"]) === pinned[0]));
      }
      showSprite(pinned[0]);
      stage.outline(pinned);
    }
  };
  function showSprite(index) {
    const use = index === void 0 ? void 0 : current?.analysis?.sprites[index];
    if (!use || use.firstVisibleFrame < 0) return;
    if (!((use.sprite.frames[stage.frame]?.alpha ?? 0) > 0)) stage.seek(use.firstVisibleFrame);
  }
  async function openFile(file) {
    const turn = ++opening;
    ui.status.textContent = `Reading ${file.name}`;
    const bytes = new Uint8Array(await file.slice(0, DEFAULT_LIMITS.maxFileBytes + 1).arrayBuffer());
    await new Promise((resolve) => setTimeout(resolve));
    if (turn !== opening) return;
    const { report, analysis } = inspectDetailed(bytes, { preset: chosenPreset() });
    current = { name: file.name, bytes, report, analysis };
    pinned = [];
    stage.clear();
    ui.body.dataset["state"] = "open";
    ui.fileName.textContent = file.name;
    document.title = `${file.name} - svga-check`;
    showReport(current);
    ui.status.textContent = `${file.name}: ${describeVerdict(report)}`;
    await showAnimation(current, turn, false);
  }
  async function showAnimation({ analysis }, turn, isForced) {
    const isTooHeavy = analysis !== null && analysis.decodedBytes > SAFE_MEMORY && !isForced;
    const isDrawable = analysis !== null && analysis.movie.width > 0 && analysis.movie.height > 0;
    ui.playAnyway.hidden = !isTooHeavy;
    ui.notice.textContent = isTooHeavy ? `The pictures need ${formatBytes(analysis.decodedBytes)} of memory. That can crash this tab.` : isDrawable ? "" : "There is nothing to play in this file.";
    ui.area.dataset["drawable"] = String(isDrawable && !isTooHeavy);
    updateControls();
    if (!analysis || !isDrawable || isTooHeavy) return;
    const bitmaps = await decodePictures(analysis.movie, analysis.pictures.keys());
    if (turn !== opening) return bitmaps.forEach((bitmap) => bitmap.close());
    stage.show(analysis.movie, bitmaps);
    updateControls();
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) stage.play();
  }
  function updateControls() {
    const { movie } = stage;
    ui.play.disabled = !stage.canPlay;
    for (const control of [ui.back, ui.forward, ui.scrubber]) control.disabled = !movie || movie.frames < 2;
    ui.scrubber.max = String(Math.max(0, (movie?.frames ?? 1) - 1));
    ui.sound.hidden = !movie || movie.audios.length === 0;
    drawStrip();
    showPosition();
  }
  function drawStrip() {
    if (current?.analysis) drawTimeline(ui.strip, current.analysis, current.report.budgets.maxDrawnSprites);
    else ui.strip.width = 0;
  }
  function showPosition() {
    const { movie, frame, isPlaying } = stage;
    const drawn = current?.analysis?.drawnPerFrame[frame] ?? 0;
    ui.play.textContent = isPlaying ? "Pause" : "Play";
    ui.position.textContent = movie ? `Frame ${frame} of ${Math.max(0, movie.frames - 1)}, ${drawn} drawn` : "";
    ui.scrubber.value = String(frame);
    ui.scrubber.setAttribute("aria-valuetext", `Frame ${frame}, ${drawn} sprites drawn`);
  }
  function showReport({ report, analysis }) {
    ui.verdict.textContent = describeVerdict(report);
    ui.verdict.dataset["verdict"] = report.verdict;
    ui.findings.replaceChildren(...buildFindings(report.findings, actions));
    ui.facts.replaceChildren(...report.facts ? buildFacts(report.facts) : []);
    ui.copy.hidden = report.verdict === "ok";
    if (analysis) fillSprites(ui.sprites, analysis, actions);
    else ui.sprites.replaceChildren();
    ui.body.dataset["readable"] = String(analysis !== null);
  }
  var chosenPreset = () => isPresetName(ui.preset.value) ? ui.preset.value : "default";
  function checkAgain() {
    if (!current) return;
    current.report = inspectDetailed(current.bytes, { preset: chosenPreset() }).report;
    showReport(current);
    drawStrip();
  }
  async function copyMessage() {
    if (!current) return;
    const text4 = writeMessage(label(current.name), current.report);
    const isCopied = await navigator.clipboard.writeText(text4).then(() => true, () => false);
    ui.status.textContent = ui.copy.textContent = isCopied ? "Copied" : "The browser did not allow copying";
    setTimeout(() => ui.copy.textContent = "Copy for the designer", 2e3);
  }
  function setBackground(value) {
    ui.area.dataset["background"] = value;
    for (const option of ui.backgrounds) option.checked = option.value === value;
  }
  async function toggleSound() {
    await stage.sound.turn(!stage.sound.isOn);
    ui.sound.textContent = stage.sound.isOn ? "Sound on" : "Sound off";
    ui.sound.setAttribute("aria-pressed", String(stage.sound.isOn));
  }
  var togglePlay = () => stage.isPlaying ? stage.pause() : stage.play();
  var KEYS = {
    " ": togglePlay,
    ArrowLeft: () => stage.step(-1),
    ArrowRight: () => stage.step(1),
    Home: () => stage.seek(0),
    End: () => stage.seek(Number.MAX_SAFE_INTEGER),
    b: () => setBackground(BACKGROUNDS[(BACKGROUNDS.findIndex((name) => name === ui.area.dataset["background"]) + 1) % BACKGROUNDS.length]),
    m: () => void (ui.sound.hidden || toggleSound()),
    Escape: () => actions.pin([])
  };
  function onKey(event) {
    if (!stage.movie || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target;
    const isScrubber = target === ui.scrubber;
    if (!isScrubber && target.closest("input, select")) return;
    if (event.key === " " && target.closest("button, summary, a")) return;
    const action = KEYS[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  }
  function connect() {
    for (const button of ui.openButtons) button.addEventListener("click", () => ui.fileInput.click());
    ui.fileInput.addEventListener("change", () => {
      const [file] = ui.fileInput.files ?? [];
      ui.fileInput.value = "";
      if (file) void openFile(file);
    });
    addEventListener("dragover", (event) => {
      event.preventDefault();
      ui.body.dataset["dragging"] = "true";
    });
    addEventListener("dragleave", (event) => {
      if (!event.relatedTarget) delete ui.body.dataset["dragging"];
    });
    addEventListener("drop", (event) => {
      event.preventDefault();
      delete ui.body.dataset["dragging"];
      const [file] = event.dataTransfer?.files ?? [];
      if (file) void openFile(file);
    });
    addEventListener("keydown", onKey);
    addEventListener("resize", drawStrip);
    ui.canvas.addEventListener("contextmenu", (event) => event.preventDefault());
    ui.play.addEventListener("click", togglePlay);
    ui.back.addEventListener("click", () => stage.step(-1));
    ui.forward.addEventListener("click", () => stage.step(1));
    ui.sound.addEventListener("click", () => void toggleSound());
    ui.scrubber.addEventListener("input", () => stage.seek(Number(ui.scrubber.value)));
    ui.scrubber.addEventListener("pointerdown", () => stage.pause());
    for (const option of ui.backgrounds) option.addEventListener("change", () => setBackground(option.value));
    ui.preset.addEventListener("change", checkAgain);
    ui.copy.addEventListener("click", () => void copyMessage());
    ui.playAnyway.addEventListener("click", () => current && void showAnimation(current, opening, true));
  }
  connect();
})();
