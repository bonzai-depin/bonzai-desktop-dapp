/**
 * The local pipeline a companion's voice needs, as `/audio/quality/persona` decides it (diffuser.py,
 * audio_quality_persona). A companion with a stored voice sample is restored from that sample, which needs
 * only the cloning model: the server plans `audio_quality_clone`. A companion without one has its voice
 * designed first, which also needs Kokoro and its tagger: `audio_quality_persona`.
 */
export const voicePipelineFor = (companion) => (companion?.voiceSample ? 'audio_quality_clone' : 'audio_quality_persona');
