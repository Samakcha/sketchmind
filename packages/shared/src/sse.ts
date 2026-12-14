export interface SSEMessage {
  event: string;
  data: string;
}

/**
 * Incremental Server-Sent Events parser. Feed it text chunks as they arrive;
 * it returns every complete message so far and keeps the rest buffered.
 */
export function createSSEParser() {
  let buffer = '';
  return {
    push(chunk: string): SSEMessage[] {
      buffer += chunk.replace(/\r\n?/g, '\n');
      const messages: SSEMessage[] = [];
      let sep: number;
      while ((sep = buffer.indexOf('\n\n')) !== -1) {
        const block = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        let event = 'message';
        const data: string[] = [];
        for (const line of block.split('\n')) {
          if (!line || line.startsWith(':')) continue;
          const colon = line.indexOf(':');
          const field = colon === -1 ? line : line.slice(0, colon);
          let value = colon === -1 ? '' : line.slice(colon + 1);
          if (value.startsWith(' ')) value = value.slice(1);
          if (field === 'event') event = value;
          else if (field === 'data') data.push(value);
        }
        if (data.length) messages.push({ event, data: data.join('\n') });
      }
      return messages;
    },
  };
}
