import { TranscriptStore } from './TranscriptStore';

/** A task's transcript, kept across restarts. */
export abstract class TaskTranscriptStore extends TranscriptStore {}
