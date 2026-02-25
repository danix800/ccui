declare module 'openai' {
  export default class OpenAI {
    constructor(opts: { apiKey: string });
    chat: {
      completions: {
        create(args: unknown): Promise<unknown>;
      };
    };
  }
}
