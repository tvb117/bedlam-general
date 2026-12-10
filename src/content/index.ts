import { ILLNESS_DEFS } from './illnesses';
import { OBJECT_DEFS } from './objects';
import { ROOM_DEFS } from './rooms';
import type { Content } from './types';

export const CONTENT: Content = { rooms: ROOM_DEFS, objects: OBJECT_DEFS, illnesses: ILLNESS_DEFS };
