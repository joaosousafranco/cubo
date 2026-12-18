import {
  AppWindow,
  Globe,
  MessagesSquare,
  Presentation,
  Shapes,
  SquareTerminal,
  Users,
} from 'lucide-react';

/** The icon of each pane of the dock, wherever it is offered. */
export const DOCK_ICONS = {
  terminal: SquareTerminal,
  browser: Globe,
  chat: MessagesSquare,
  people: Users,
  apps: AppWindow,
  designs: Shapes,
  presentations: Presentation,
} as const;
