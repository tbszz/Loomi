// macOS local OCR through the system Vision framework.
// Run with: osascript -l JavaScript ocr-image-macos.js <image path>
// JXA ships with every macOS install, so this needs no Xcode, Python or Homebrew.
// Prints recognized lines (top to bottom) to stdout.
ObjC.import('Vision');

function run(argv) {
  const url = $.NSURL.fileURLWithPath(argv[0]);
  const handler = $.VNImageRequestHandler.alloc.initWithURLOptions(url, $({}));
  const request = $.VNRecognizeTextRequest.alloc.init;
  request.recognitionLevel = 0; // VNRequestTextRecognitionLevelAccurate
  request.usesLanguageCorrection = true;
  request.recognitionLanguages = $(['zh-Hans', 'en-US']);
  const error = $();
  if (!handler.performRequestsError($([request]), error)) throw new Error('Vision text recognition failed');
  const results = request.results;
  const lines = [];
  for (let index = 0; index < results.count; index++) {
    const candidates = results.objectAtIndex(index).topCandidates(1);
    if (candidates.count) lines.push(candidates.objectAtIndex(0).string.js);
  }
  return lines.join('\n');
}
