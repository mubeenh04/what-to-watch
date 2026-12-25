import { requireOptionalNativeModule, type NativeModule } from 'expo';

export type Drive = { path: string; label: string };
export type ListedFile = { path: string; size: number; modified: number };

type Events = { onHoldOk(): void };

declare class DrivePlayer extends NativeModule<Events> {
  isVlcInstalled(): boolean;
  hasAccess(): boolean;
  requestAccess(): boolean;
  drives(): Promise<Drive[]>;
  find(root: string, paths: string[]): Promise<(string | null)[]>;
  list(
    root: string,
    folders: string[],
    extensions: string[],
    skipFolders: string[],
    minSize: number,
  ): Promise<{ files: ListedFile[]; unreadable: string[] }>;
  play(path: string, title: string, position: number): Promise<{ position: number | null; duration: number | null }>;
  openNetflix(url: string): boolean;
  setHoldOk(on: boolean): void;
}

/** null where it isn't built in: iOS, the web, Expo Go and app versions from before it existed. */
export default requireOptionalNativeModule<DrivePlayer>('DrivePlayer');
