// What is different on a phone: how Android is asked for things. It runs before the page, which is the same one the computer shows.
{
  const facts = window.PHONE = JSON.parse(Native.facts());
  document.documentElement.classList.add('phone');
  document.documentElement.style.setProperty('--top', (facts.top ?? 0) + 'px');
  document.documentElement.style.setProperty('--low', (facts.low ?? 0) + 'px');
  const waiting = new Map(), ears = {};
  let count = 0;
  window.phoneReply = (id, worked, value) => { const [done, fail] = waiting.get(id) ?? []; waiting.delete(id); worked ? done?.(value) : fail?.(value); };
  window.phoneEvent = (name, payload) => ears[name]?.forEach(f => f({ payload }));
  // These only mean something on a computer.
  const nothing = new Set(['shown', 'here', 'level', 'shape', 'forget_learning']);
  window.__TAURI__ = {
    core: { invoke: (name, args = {}) => nothing.has(name) ? Promise.resolve(null) : new Promise((done, fail) => { waiting.set(++count, [done, fail]); Native.call(count, name, JSON.stringify(args)); }) },
    event: { listen: async (name, f) => { (ears[name] ??= []).push(f); return () => {}; } },
  };
}
