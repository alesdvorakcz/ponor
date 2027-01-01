module.exports = {
  preset: 'jest-expo',
  // `.superpowers/` is this repo's gitignored scratch space, and agents working here write
  // probe files into it. Jest sweeps the whole tree, so a scratch `*.test.ts` there turns
  // `npm test` red over code that is not part of the app and is not even committed — which
  // has already happened once mid-session. Ignored alongside the build outputs for the same
  // reason: none of it is source.
  //
  // `.claude/` holds other sessions' git worktrees (`.claude/worktrees/<name>`), each a full copy
  // of the repo with its own `node_modules` (#33). Their tests are not this checkout's, and
  // ignoring them is not enough on its own: each worktree's root `__mocks__/` is another manual
  // mock for the same package, Jest may resolve to a worktree's copy, and that copy imports a
  // second React — the app's own map suites then fail with a null `useRef`. So `.claude/` leaves
  // the module map too. Both are anchored at `<rootDir>`: inside a worktree every path contains
  // `/.claude/`, and an unanchored pattern would ignore all of that worktree's own tests.
  //
  // `scripts/` holds Node tools whose tests are plain `node:test` ES modules (`scripts/osm`, #76).
  // Jest cannot load them as CommonJS, and CI runs them with `node --test` in a step of its own.
  //
  // `website/` is the public website (#181): its own packages, its own React and its own test runner
  // (`npm test` there), so it leaves the module map as well, for the reason `.claude/` does.
  testPathIgnorePatterns: ['/node_modules/', '/ios/', '/android/', '/.superpowers/', '<rootDir>/\\.claude/', '<rootDir>/scripts/', '<rootDir>/website/'],
  modulePathIgnorePatterns: ['<rootDir>/\\.claude/', '<rootDir>/website/'],
  // Watchman's daemon cannot start on this machine, and Metro/Jest's probe
  // for it has no timeout, so it hangs indefinitely and crashes Jest with
  // an unhandled 'error' event. Not in the brief; added because Jest is
  // otherwise unusable here.
  watchman: false,
  // react-native-gesture-handler's own Jest setup, which mocks its native module (#86). Since
  // gesture-handler 3 a `GestureDetector` attaches its handlers through that module as soon as
  // it renders under a `GestureHandlerRootView` — which it now must, see
  // `src/testing/gestureRoot.tsx` — and Jest has no native side to attach to. Jest appends this
  // to jest-expo's own `setupFiles` rather than replacing them.
  setupFiles: ['react-native-gesture-handler/jestSetup.js'],
  // Reanimated's own resolver (the rail's motion, #143): without it anything that imports Reanimated
  // asks for a native module Jest has not got. It hands every other request on.
  resolver: 'react-native-reanimated/jest/resolver.js',
  // ...and with Reanimated there to be found, gesture-handler asks it for the UI thread's runtime a
  // moment after it is imported, which Jest has not got either. Its browser version asks for nothing.
  moduleNameMapper: {
    '^\\./installUIRuntimeBindings$': '<rootDir>/node_modules/react-native-gesture-handler/src/handlers/gestures/installUIRuntimeBindings.web.ts',
  },
  // A test that prints to console.error fails (#61); see the file for why and how a test that
  // means to provoke one says so.
  //
  // And every suite starts at the ordinary text size (#200), which React Native's mock doubles.
  setupFilesAfterEnv: ['<rootDir>/src/testing/failOnConsoleError.ts', '<rootDir>/src/testing/ordinaryText.ts'],
};
