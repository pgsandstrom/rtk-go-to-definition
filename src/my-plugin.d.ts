// my-plugin is built without declarations; this describes the part of it the extension reuses.
declare module 'my-plugin/out/util' {
  export function firstWholeWordIndex(rawFileContent: string, word: string): number
}
