export async function copyPublicLink(
  path: string,
  origin: string,
  clipboard: { writeText(text: string): Promise<void> },
): Promise<string> {
  const absolute = new URL(path, origin).toString();
  await clipboard.writeText(absolute);
  return absolute;
}
