export function createWalkVoice() {
  const folder = 'assets/navigation/';
  const buffers = new Map();
  const playing = new Set();
  let context, distances, revision = 0;

  async function unlock() {
    if (!context) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      context = new AudioContext();
    }
    if (context.state !== 'running') await context.resume();
  }

  async function load(file) {
    const response = await fetch(folder + file);
    if (!response.ok) throw new Error('Walking audio unavailable');
    return response;
  }

  function buffer(file) {
    if (!buffers.has(file)) {
      buffers.set(file,load(file+'.mp3').then(response => response.arrayBuffer())
        .then(bytes => context.decodeAudioData(bytes)).catch(error => {
          buffers.delete(file);
          throw error;
        }));
    }
    return buffers.get(file);
  }

  async function distanceClip(metres) {
    distances ??= load('distances.json').then(response => response.json()).catch(error => {
      distances = undefined;
      throw error;
    });
    const [times, audio] = await Promise.all([distances,buffer('distances')]);
    const closest = Object.keys(times).map(Number)
      .reduce((a,b) => Math.abs(a-metres) <= Math.abs(b-metres) ? a : b);
    const [offset,length] = times[closest];
    return {audio,offset,length};
  }

  function pause() {
    revision++;
    for (const source of playing) source.stop();
    playing.clear();
  }

  async function play({distance,file}) {
    pause();
    const current = revision;
    await unlock();
    const parts = [];
    if (distance) parts.push(distanceClip(distance));
    if (file) parts.push(buffer(file).then(audio => ({audio,offset:0,length:audio.duration})));
    const clips = await Promise.all(parts);
    if (current !== revision) return false;

    let start = context.currentTime + .025;
    for (const {audio,offset,length} of clips) {
      const source = context.createBufferSource();
      source.buffer = audio;
      source.connect(context.destination);
      playing.add(source);
      source.onended = () => {
        playing.delete(source);
        source.disconnect();
      };
      source.start(start,offset,length);
      start += length + .13;
    }
    return true;
  }

  return {unlock,play,pause};
}
