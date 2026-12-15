// Test helper: runs a Messages-API style mock (one that answers with tool_use
// blocks) the way the Claude Agent SDK runs a turn. Tools go through `execute`
// until the mock answers with text. Production code only sees `runTools`.
export function sdkModel(fn, { maxTurns = 8 } = {}) {
  const request = args => fn(args);
  request.runTools = async ({ execute, messages = [], ...args }) => {
    const history = [...messages];
    for (let turn = 0; turn < maxTurns; turn++) {
      const response = await fn({ ...args, messages: history });
      const calls = (response?.content || []).filter(block => block.type === 'tool_use');
      if (!calls.length) return response;
      history.push({ role: 'assistant', content: response.content });
      const results = [];
      for (const call of calls) {
        try {
          results.push({ type: 'tool_result', tool_use_id: call.id, content: JSON.stringify(await execute(call.name, call.input || {}, {})) });
        } catch (error) {
          if (args.signal?.aborted) throw error;
          results.push({ type: 'tool_result', tool_use_id: call.id, content: JSON.stringify({ error: error.message }), is_error: true });
        }
      }
      history.push({ role: 'user', content: results });
    }
    throw new Error('Agent 已达到最大轮数。');
  };
  return request;
}

// Wraps runCareerAgent so plain function mocks run through sdkModel.
export const withSdkModel = run => options => run({ ...options, model: typeof options.model === 'function' && !options.model.runTools ? sdkModel(options.model) : options.model });
