// Parses `data:` lines from a fetch() ReadableStream body (Web Streams API, Node >= 18).
export async function* parseSSELines(body) {
  const decoder = new TextDecoder();
  let buffer = "";

  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    const parts = buffer.split("\n");
    buffer = parts.pop(); // keep the last (possibly incomplete) line

    for (const line of parts) {
      const stripped = line.replace(/\r$/, ""); // strip trailing \r only (keep trailing spaces for data: lines)
      if (stripped.startsWith("data: ")) {
        yield stripped.slice(6);
      }
    }
  }

  // flush any remaining buffered line
  const stripped = buffer.replace(/\r$/, "");
  if (stripped.startsWith("data: ")) {
    yield stripped.slice(6);
  }
}
