import { parseSong } from './timeline'

self.onmessage = (event: MessageEvent<ArrayBuffer>) => {
  try {
    self.postMessage({ song: { ...parseSong(new Uint8Array(event.data)), binary: event.data } }, { transfer: [event.data] })
  } catch (error) {
    self.postMessage({
      error: error instanceof Error && error.message === 'unsupportedMidi' ? 'unsupportedMidi' : 'badMidi',
    })
  }
}
