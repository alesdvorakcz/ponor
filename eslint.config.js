// https://docs.expo.dev/guides/using-eslint/
const { defineConfig, globalIgnores } = require('eslint/config');
const expoConfig = require("eslint-config-expo/flat");

module.exports = defineConfig([
  expoConfig,
  // `npm run lint` is `expo lint .`, the whole repository (#47): without the dot it reads only `src`.
  // So what nobody here wrote is named, all of it git-ignored: builds, generated files, the native
  // projects, and the other checkouts and scratch folders a session keeps inside this one.
  globalIgnores([
    "dist/**",
    "web-build/**",
    ".expo/**",
    "expo-env.d.ts",
    "ios/**",
    "android/**",
    "public/maplibre-gl-worker.mjs",
    ".claude/worktrees/**",
    ".superpowers/**",
    // The public website (#181) is a project of its own beside the app; this config's globals and
    // rules are React Native's.
    "website/**",
    // Written here, and not ignored by git: a Workflow script is a body Claude Code's Workflow runtime
    // wraps in a function. Its top-level `return` is valid only there, and is a parse error to ESLint.
    ".claude/workflows/**",
  ]),
  {
    // Plain-Node build scripts, not app code: they run under `node`, not Metro,
    // so Node's globals are legitimately in scope. Without this the linter
    // reports `'Buffer' is not defined` in build-icons.mjs. Declaring the
    // globals for these directories keeps no-undef enforced everywhere else,
    // which is the opposite of switching the rule off. Config plugins (`plugins/`) run under
    // Node at prebuild for the same reason, and `.cjs` is a build script too (issue #2).
    files: ["scripts/**/*.mjs", "scripts/**/*.js", "scripts/**/*.cjs", "plugins/**/*.js"],
    languageOptions: {
      globals: {
        Buffer: "readonly",
        __dirname: "readonly",
        __filename: "readonly",
        console: "readonly",
        process: "readonly",
        URL: "readonly",
        fetch: "readonly",
      },
    },
  },
  {
    // The config plugins' tests are plain `.js`, where `no-undef` stays on (eslint-config-expo
    // turns it off only for TypeScript, which is why the `.test.ts` files in `src/` never needed
    // this), and nothing declares Jest's globals to ESLint. So they are named here, one by one,
    // for the same reason the Node block above names its globals: no-undef stays on for
    // everything these files do not declare.
    files: ["plugins/**/*.test.js"],
    languageOptions: {
      globals: {
        describe: "readonly",
        it: "readonly",
        test: "readonly",
        expect: "readonly",
        beforeAll: "readonly",
        afterAll: "readonly",
        beforeEach: "readonly",
        afterEach: "readonly",
        jest: "readonly",
      },
    },
  },
  {
    // DESIGN.md: components read colour and font-family values from src/theme, never
    // write them as literals. Scoped to component code only, so src/theme/** (where the
    // tokens legitimately live) is untouched, and test files are excluded since they
    // correctly pin literal values to assert against.
    //
    // src/screens/** is listed alongside src/app/** and src/components/**: screens render
    // UI just as directly as components do, and src/app/** itself now holds nothing but
    // thin route re-exports (see src/app/index.tsx) — without this, moving a screen out of
    // the swept routes directory would silently drop it out of this rule's coverage too.
    files: [
      "src/app/**/*.ts",
      "src/app/**/*.tsx",
      "src/components/**/*.ts",
      "src/components/**/*.tsx",
      "src/screens/**/*.ts",
      "src/screens/**/*.tsx",
    ],
    ignores: ["**/*.test.ts", "**/*.test.tsx"],
    rules: {
      "no-restricted-syntax": ["error",
        { selector: "Literal[value=/^#[0-9a-fA-F]{3,8}$/]", message: "Colour literals belong in src/theme/tokens.js." },
        { selector: "Property[key.name='fontFamily'] > Literal", message: "Font families come from tokens via src/theme/fonts.ts." },
      ],
    },
  },
  {
    // A live read goes through src/db/useLiveQuery.ts, which reads once per window. Drizzle's hook
    // of the same name reads the whole list again for every changed row, and a catalogue download
    // changes thousands (#76).
    files: ["src/**/*.ts", "src/**/*.tsx"],
    rules: {
      "no-restricted-imports": ["error", {
        paths: [{
          name: "drizzle-orm/expo-sqlite",
          importNames: ["useLiveQuery"],
          message: "Use src/db/useLiveQuery.ts: drizzle's hook reads again for every changed row.",
        }],
      }],
    },
  },
]);
