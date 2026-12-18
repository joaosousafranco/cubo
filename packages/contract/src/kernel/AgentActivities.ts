import type { TaskDoing, ToolActivity } from './AgentActivity';

/** What an agent's activity shows of the person at work. */
export class AgentActivities {
  /** What a tool call shows its agent doing; an update that names neither its kind nor its title changes nothing. */
  doingOf(activity: Pick<ToolActivity, 'kind' | 'title'>): TaskDoing | undefined {
    if (activity.title && /browser/i.test(activity.title)) return 'browsing';
    switch (activity.kind) {
      case 'edit':
      case 'delete':
      case 'move':
        return 'typing';
      case 'read':
      case 'search':
        return 'reading';
      case 'execute':
        return 'running';
      case 'fetch':
        return 'browsing';
      case undefined:
        return activity.title ? 'thinking' : undefined;
      default:
        return 'thinking';
    }
  }
}
