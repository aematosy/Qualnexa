export interface ModelOption { id: string; label?: string }

/** Lists also bring models of voice, images or search, which cannot hold this conversation. */
const NOT_CHAT = /embed|whisper|tts|dall-e|image|imagen|veo|audio|realtime|live|moderation|sora|transcri|babbage|davinci|instruct|search|robotics|computer-use|aqa|learnlm|gemma|lyria/i;

const version = (id: string) => Number(/(\d+(?:\.\d+)?)/.exec(id)?.[1] ?? 0);

export function chatModels(models: ModelOption[]): ModelOption[] {
  const chat = models.filter((model) => !NOT_CHAT.test(model.id));
  return chat.length > 0 ? chat : models;
}

/** The one to start with: the one in use, the usual one, or the newest general one. */
export function suggestedModel(provider: string, models: ModelOption[], ...wanted: (string | undefined)[]): string {
  const known = wanted.find((id) => id && models.some((model) => model.id === id));
  if (known) return known;
  const general = provider === "openai" ? /^gpt-\d+(\.\d+)?$/ : provider === "gemini" ? /^gemini-\d+(\.\d+)?-flash$/ : undefined;
  const newest = general && models.filter((model) => general.test(model.id)).sort((left, right) => version(right.id) - version(left.id))[0];
  return (newest ?? models[0])?.id ?? "";
}
