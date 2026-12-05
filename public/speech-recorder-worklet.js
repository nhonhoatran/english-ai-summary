/* global AudioWorkletProcessor, registerProcessor */

class SpeechRecorderProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.maxFrames = options.processorOptions.maxFrames;
    this.frames = 0;
    this.stopped = false;
    this.port.onmessage = ({ data }) => {
      if (data?.type !== "stop") return;
      this.stopped = true;
      this.port.postMessage({ type: "stopped" });
    };
  }

  process(inputs) {
    if (this.stopped) return false;
    const channels = inputs[0];
    if (!channels?.length || !channels[0].length) return true;
    const length = Math.min(channels[0].length, this.maxFrames - this.frames);
    const mono = new Float32Array(length);
    for (const channel of channels) {
      for (let index = 0; index < length; index++) mono[index] += channel[index] / channels.length;
    }
    this.frames += length;
    this.port.postMessage({ type: "samples", samples: mono }, [mono.buffer]);
    if (this.frames >= this.maxFrames) {
      this.stopped = true;
      this.port.postMessage({ type: "limit" });
      return false;
    }
    return true;
  }
}

registerProcessor("speech-recorder", SpeechRecorderProcessor);
