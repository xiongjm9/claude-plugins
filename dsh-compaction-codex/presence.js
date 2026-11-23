/**
 * Loader entry the plugin market can see.
 *
 * Compaction is mounted inside each agent preset. Those rows replace
 * preset-standard and the others, so the loader's top-level name stays
 * @deepseek-ai/dsh-agent-preset. The market then keeps saying the bundle
 * needs a restart. This entry exists so that name is dsh-compaction-codex.
 * It does not register an engine.
 */
export function apply() {}
