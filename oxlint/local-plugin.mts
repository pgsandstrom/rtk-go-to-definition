import { definePlugin } from "@oxlint/plugins"

import { noEmptyObjectAssertion } from "./no-empty-object-assertion.mts"

export default definePlugin({
  meta: { name: "local" },
  rules: {
    "no-empty-object-assertion": noEmptyObjectAssertion,
  },
})
