/** mammoth's browser build ships without types; this is the part DocumentPreview uses. */
declare module 'mammoth/mammoth.browser' {
  interface Message {
    type: 'warning' | 'error'
    message: string
  }
  export function convertToHtml(input: {
    arrayBuffer: ArrayBuffer
  }): Promise<{ value: string; messages: Message[] }>
}
