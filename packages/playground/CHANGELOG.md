# Change Log

## 1.4.0

### Minor Changes

- Save PNG and SVG in Playground with the same export dialogs as GenomeSpy App.

  Playground offers separate Save PNG and Save SVG actions. The PNG dialog
  supports scale and background settings, and the SVG dialog previews which
  layers will be rasterized. Playground's toolbar menus support keyboard
  navigation and announce the selected renderer.

  App and Playground use controls from the standalone
  `@genome-spy/ui-components` package. App gains keyboard-accessible tabs,
  accessible labels for selection and threshold controls, and a
  keyboard-scrollable data preview. Escape clears the MultiSelect search while
  preserving selected values. Applications can theme the shared controls and
  native form fields with scoped CSS custom properties.
  ([#756](https://github.com/genome-spy/genome-spy/pull/756))
  [@tuner](https://github.com/tuner)

### Patch Changes

- Keep the Playground editor and visualization usable when browser storage is
  blocked or full, and show when local autosave is unavailable.
  ([`81ff68b`](https://github.com/genome-spy/genome-spy/commit/81ff68b0889de1dde10562778e3ccc0918063404))
  [@tuner](https://github.com/tuner)
- Preserve focus on Playground parameter controls when example documentation
  loads.
  ([`896dce3`](https://github.com/genome-spy/genome-spy/commit/896dce3bbc8d7a022103136f25561ae22141c1d4))
  [@tuner](https://github.com/tuner)
- Keep keyboard focus inside the Playground Examples drawer while it is open and
  give the Examples and Export Image dialogs accessible names.
  ([`59bfc5a`](https://github.com/genome-spy/genome-spy/commit/59bfc5ae7591f55868a2dfb8349f6ce7da2105d2))
  [@tuner](https://github.com/tuner)
- Keep Playground toolbar menus centered in browsers without CSS anchor
  positioning.
  ([`c9d6d21`](https://github.com/genome-spy/genome-spy/commit/c9d6d214d212458d773ae5918aa6e091bfcfd70e))
  [@tuner](https://github.com/tuner)
- Open Playground specs that use the `publish` transform without prompting for
  file uploads for datasets computed by the spec.
  ([`cbdcea5`](https://github.com/genome-spy/genome-spy/commit/cbdcea55b190cc1b4c2c979cca6eca9388cccc65))
  [@tuner](https://github.com/tuner)
- Keep the Playground editor and URL in sync when switching examples or
  navigating history, and show an error if a linked specification cannot be
  loaded.
  ([`7022727`](https://github.com/genome-spy/genome-spy/commit/7022727393e5351702c6d540ece9b557596051a1))
  [@tuner](https://github.com/tuner)
- Resize the main Playground panes with a keyboard, touchscreen, or pen in both
  layout orientations.
  ([`fa052e9`](https://github.com/genome-spy/genome-spy/commit/fa052e99c0b1142641e8de79d893f5249c0e572b))
  [@tuner](https://github.com/tuner)
- Show which Playground uploads failed, keep valid files from the same
  selection, and show an empty preview for datasets with no rows.
  ([`422fbf3`](https://github.com/genome-spy/genome-spy/commit/422fbf39e60799133290bc8c9ccf6edd1177f1ad))
  [@tuner](https://github.com/tuner)
- Updated dependencies
  [[`15aae2c`](https://github.com/genome-spy/genome-spy/commit/15aae2ca2e7e84b789681b696e73b06ca16667e2),
  [`d40440d`](https://github.com/genome-spy/genome-spy/commit/d40440dde801cb88e29bf0aa62d2c99fac4c93b0),
  [`2e1273e`](https://github.com/genome-spy/genome-spy/commit/2e1273e794625a33139a98dcd4d57d793af91690),
  [`447df59`](https://github.com/genome-spy/genome-spy/commit/447df59cb448394cd8f66e5ad3ea6c933cc7bc0b),
  [`d688411`](https://github.com/genome-spy/genome-spy/commit/d6884111992f913c4c88f395b2907d939d9c7db0),
  [`0e1d13c`](https://github.com/genome-spy/genome-spy/commit/0e1d13ca3ac511edd45e9e0719e0842e3a0314e5),
  [`9a1a09f`](https://github.com/genome-spy/genome-spy/commit/9a1a09f33f6c8dfe7cfcd877a7658fe4baf4ec81),
  [`56f8cef`](https://github.com/genome-spy/genome-spy/commit/56f8cef080482ad272e4937fe9f43c4e34f42656),
  [`af6e7d2`](https://github.com/genome-spy/genome-spy/commit/af6e7d27226d9372583836cba83a68792eb95010),
  [`a7ff03a`](https://github.com/genome-spy/genome-spy/commit/a7ff03af48859d2be5326e79df92a6ab5ee25448),
  [`083b5d5`](https://github.com/genome-spy/genome-spy/commit/083b5d5b3750b116d2bd3561a640f7e4c6f293d7),
  [`67a6c66`](https://github.com/genome-spy/genome-spy/commit/67a6c6672bd6d47069c19bc6447b836586006b60),
  [`2b9f37a`](https://github.com/genome-spy/genome-spy/commit/2b9f37ada117eb4695ecd9f415010b699a2f8d51),
  [`7333f13`](https://github.com/genome-spy/genome-spy/commit/7333f13a7018ec5589ca1405aea0c5859623f629),
  [`04bbc07`](https://github.com/genome-spy/genome-spy/commit/04bbc07051dca2c96bfcad11c2bf3d1ec2f88dc4),
  [`edf6104`](https://github.com/genome-spy/genome-spy/commit/edf61040901fecfd62a39e5dfcd37a6e8a729402),
  [`6c5f43b`](https://github.com/genome-spy/genome-spy/commit/6c5f43b97d7565fb6cf9c27a9d21e85e55c5b213),
  [`ebdbef8`](https://github.com/genome-spy/genome-spy/commit/ebdbef8c692ef303b6af59d718648c84ffaafa1d),
  [`bbc4b72`](https://github.com/genome-spy/genome-spy/commit/bbc4b7226c77ad4cb293b97d5501a88dadd89173),
  [`d907cc8`](https://github.com/genome-spy/genome-spy/commit/d907cc812d9d432aa61a2ed1527d069ede51bc85),
  [`f71d29a`](https://github.com/genome-spy/genome-spy/commit/f71d29a3b751ec2b8247b1bdb43d0eafba572e13),
  [`2d8a33d`](https://github.com/genome-spy/genome-spy/commit/2d8a33d9b103952b1892aea8c344c76a296114b8),
  [`ad6ce5d`](https://github.com/genome-spy/genome-spy/commit/ad6ce5d037b8573305095e575675c9847befd32d),
  [`11a2428`](https://github.com/genome-spy/genome-spy/commit/11a24288e7feb730194cf8c40aea42b8ba2bb526),
  [`ae200bd`](https://github.com/genome-spy/genome-spy/commit/ae200bd65ef4b5f9da78100378fd616260b24165),
  [`561d054`](https://github.com/genome-spy/genome-spy/commit/561d05469cd0039d5145b3d92a47df6be523a306),
  [`a0447eb`](https://github.com/genome-spy/genome-spy/commit/a0447eb20f82e5f705b18b0b79eae95faaa7bbcb),
  [`ad6ce5d`](https://github.com/genome-spy/genome-spy/commit/ad6ce5d037b8573305095e575675c9847befd32d),
  [`30de31c`](https://github.com/genome-spy/genome-spy/commit/30de31cf2e97a7e022b39efcfe292c10da39cdd2),
  [`596f5e3`](https://github.com/genome-spy/genome-spy/commit/596f5e3dc0a9bff8f66dd7cb3f9bb620f9f7a00d),
  [`9b5fe9f`](https://github.com/genome-spy/genome-spy/commit/9b5fe9fd797dd8e0c907a4f48cec8f117003fbca),
  [`9ba805a`](https://github.com/genome-spy/genome-spy/commit/9ba805a39788abbd1ca4acf9454ff1efe48a524e),
  [`bccf4c4`](https://github.com/genome-spy/genome-spy/commit/bccf4c48b62acfe3389a2c0b0d307da9725b3b6d),
  [`13069e4`](https://github.com/genome-spy/genome-spy/commit/13069e4090703da682dae8d1e04400800db7ce03),
  [`b20330b`](https://github.com/genome-spy/genome-spy/commit/b20330b8916807c195b1cbbf42486b496a3bc652),
  [`d96581a`](https://github.com/genome-spy/genome-spy/commit/d96581ad70d1aca423534f1e0ca0a0a115b4708c),
  [`2b9f37a`](https://github.com/genome-spy/genome-spy/commit/2b9f37ada117eb4695ecd9f415010b699a2f8d51),
  [`b36f664`](https://github.com/genome-spy/genome-spy/commit/b36f664d8b9e2f51a7dd225c22d7a164ec321450),
  [`be49ec8`](https://github.com/genome-spy/genome-spy/commit/be49ec8dec69582196929b3d38f09c25bf3313ed),
  [`7421666`](https://github.com/genome-spy/genome-spy/commit/74216666858945d3cdbfef6cd84e4069d4bcdad6),
  [`2b9f37a`](https://github.com/genome-spy/genome-spy/commit/2b9f37ada117eb4695ecd9f415010b699a2f8d51),
  [`38eb249`](https://github.com/genome-spy/genome-spy/commit/38eb2492e178a1e318ad99b2af2fc5667fb884b2),
  [`dca3fa0`](https://github.com/genome-spy/genome-spy/commit/dca3fa084bac106324e2af2c8674ee15dbdb880a),
  [`03729f4`](https://github.com/genome-spy/genome-spy/commit/03729f4be36021aaed6009d58ee5b440490421bc),
  [`2b9f37a`](https://github.com/genome-spy/genome-spy/commit/2b9f37ada117eb4695ecd9f415010b699a2f8d51),
  [`d09ac84`](https://github.com/genome-spy/genome-spy/commit/d09ac84af30dd7e9eac386621325dffe589c97b6),
  [`c904ff8`](https://github.com/genome-spy/genome-spy/commit/c904ff898f89398302bf5a49bcf6da7af1e8cf78),
  [`b06f14f`](https://github.com/genome-spy/genome-spy/commit/b06f14fd03fda39de59ad70407c0b18005318293),
  [`fe70b8f`](https://github.com/genome-spy/genome-spy/commit/fe70b8ff4b23af5438bcefaa8bb5cb702b01dc58),
  [`9702120`](https://github.com/genome-spy/genome-spy/commit/97021202dc9267e36fe3ecbaeedc988ad2e0e325),
  [`6250316`](https://github.com/genome-spy/genome-spy/commit/625031624912add85ba7bde23552fcf4def2335e),
  [`c226202`](https://github.com/genome-spy/genome-spy/commit/c226202993761325553e8a792ac2a0038ac2b9a4),
  [`fbee9a6`](https://github.com/genome-spy/genome-spy/commit/fbee9a651cf9f90e0cf8135e7618736e821e3c3c),
  [`e64a179`](https://github.com/genome-spy/genome-spy/commit/e64a179a2a4c513a5641cabcd267252b8b208a58),
  [`5a2b42d`](https://github.com/genome-spy/genome-spy/commit/5a2b42d33fd007c918a98d7e486b777b9d421a1b),
  [`711ae4b`](https://github.com/genome-spy/genome-spy/commit/711ae4beae9fbc83814c1576d20090286f7871e4),
  [`196fa88`](https://github.com/genome-spy/genome-spy/commit/196fa88380cdba21be6a7208d663ffa2a866e7c6),
  [`dcf6706`](https://github.com/genome-spy/genome-spy/commit/dcf67069172cb3e74a8373bc01d27c60692cec5d),
  [`f71d29a`](https://github.com/genome-spy/genome-spy/commit/f71d29a3b751ec2b8247b1bdb43d0eafba572e13),
  [`3563b81`](https://github.com/genome-spy/genome-spy/commit/3563b8164727f56edb46d579f880bb6f3ead5875),
  [`6b5d763`](https://github.com/genome-spy/genome-spy/commit/6b5d763803489d1ede093a6b05bdc4b08cdad149),
  [`e5252a4`](https://github.com/genome-spy/genome-spy/commit/e5252a4189f05018d9fbe67951e9ed38cfc542de),
  [`5762ebf`](https://github.com/genome-spy/genome-spy/commit/5762ebf19872013f57dfeaa33c5b198aa4f20c0d),
  [`01148c0`](https://github.com/genome-spy/genome-spy/commit/01148c022f7d3bf2ece0c93dfd5895ece839cf0a),
  [`7f35675`](https://github.com/genome-spy/genome-spy/commit/7f356755f578e7fee41bb70613f7841a9be9d172),
  [`fbee9a6`](https://github.com/genome-spy/genome-spy/commit/fbee9a651cf9f90e0cf8135e7618736e821e3c3c),
  [`bfbd941`](https://github.com/genome-spy/genome-spy/commit/bfbd94171ae1f1e3f57ed771ee821a098db684a2),
  [`6072882`](https://github.com/genome-spy/genome-spy/commit/60728821bfe301500b8176d32240eb09c4d93eac),
  [`5278fb7`](https://github.com/genome-spy/genome-spy/commit/5278fb70d166b4e76f98e27b6c0a15593d565365),
  [`0f85fde`](https://github.com/genome-spy/genome-spy/commit/0f85fde611c1a6d0d1157c70f95a6bcc12dfe3f0),
  [`6bbd52c`](https://github.com/genome-spy/genome-spy/commit/6bbd52c2e515a560b2913798cd020157613ada42),
  [`5131ebb`](https://github.com/genome-spy/genome-spy/commit/5131ebb7cee4ad4695f89d96319aa25d3b06948f),
  [`2457330`](https://github.com/genome-spy/genome-spy/commit/2457330ae69320676128788548d0f2b9a4beea03),
  [`7aeeb32`](https://github.com/genome-spy/genome-spy/commit/7aeeb320047661b1792152dd352d4d6ce1557107),
  [`04bbc07`](https://github.com/genome-spy/genome-spy/commit/04bbc07051dca2c96bfcad11c2bf3d1ec2f88dc4),
  [`b23683c`](https://github.com/genome-spy/genome-spy/commit/b23683c915502dde77ddbf738039bb7811ebcf1b),
  [`78c901b`](https://github.com/genome-spy/genome-spy/commit/78c901b4e20928acdef0b0dea1069686f7c1340e),
  [`5005cee`](https://github.com/genome-spy/genome-spy/commit/5005ceea93a13821a0448c34bcc7699bd62f1ea5),
  [`9437c04`](https://github.com/genome-spy/genome-spy/commit/9437c0493f399ff207e2091094b38ff0a79ea0cb),
  [`6bbd52c`](https://github.com/genome-spy/genome-spy/commit/6bbd52c2e515a560b2913798cd020157613ada42),
  [`6eafb9a`](https://github.com/genome-spy/genome-spy/commit/6eafb9a536cb68309d3e09a562817d08a6ee4675),
  [`af4074e`](https://github.com/genome-spy/genome-spy/commit/af4074e69801b774013a198c6e1d0f579b6413b6),
  [`a560cca`](https://github.com/genome-spy/genome-spy/commit/a560ccaa3408f76c62a8da332def363b46205ab9),
  [`b1cf36e`](https://github.com/genome-spy/genome-spy/commit/b1cf36e0e86c8dd142b1bd9d850523f0456be88d),
  [`b7a7c32`](https://github.com/genome-spy/genome-spy/commit/b7a7c32e0b848d77acb6dd90b44b4c4a213e0ee3),
  [`6c905b5`](https://github.com/genome-spy/genome-spy/commit/6c905b5f9cc33ab75103f768a4297c2454a0c5c9),
  [`b030e3d`](https://github.com/genome-spy/genome-spy/commit/b030e3d4d6e052d519fef655fb349dd7e17204b0),
  [`1e9ec0c`](https://github.com/genome-spy/genome-spy/commit/1e9ec0c2ebf210145db909474f92d1d00753e757),
  `23c567c`,
  [`066c3fb`](https://github.com/genome-spy/genome-spy/commit/066c3fbbe35679a1c401c5ba3e13836e4458cc41),
  [`5ea83c0`](https://github.com/genome-spy/genome-spy/commit/5ea83c06d51ebfba889aefc19e88bb7618a5401f),
  [`69e9e05`](https://github.com/genome-spy/genome-spy/commit/69e9e05956a2f1a468710be52d4710b91a21546c),
  [`2b9f37a`](https://github.com/genome-spy/genome-spy/commit/2b9f37ada117eb4695ecd9f415010b699a2f8d51),
  [`231e28d`](https://github.com/genome-spy/genome-spy/commit/231e28d2c84dfb1d6182dbe67621cc6b32c4dbfb),
  [`720650b`](https://github.com/genome-spy/genome-spy/commit/720650b0368750ebda18690437c521cb58aaa8dc),
  [`3459ea0`](https://github.com/genome-spy/genome-spy/commit/3459ea02bbcd10d3c7f56680583ce3b7d744fd78),
  [`2456589`](https://github.com/genome-spy/genome-spy/commit/2456589dbdf57b80d589ea0f28f87b01fb44fcd8),
  [`09f50e8`](https://github.com/genome-spy/genome-spy/commit/09f50e805a5c8b17a9c63bd60f9fd4426ee3d487),
  [`0cd1066`](https://github.com/genome-spy/genome-spy/commit/0cd106618fc669919d2753b91868611c7565782c),
  [`15c1bc9`](https://github.com/genome-spy/genome-spy/commit/15c1bc96d741e3e1cb0048a1f969263cd26b6669),
  [`bfa55d9`](https://github.com/genome-spy/genome-spy/commit/bfa55d9dadbdfb2205d58596b4c731617be23d34)]:
  - @genome-spy/core@1.4.0
  - @genome-spy/inspector@1.4.0

## 1.3.0

### Patch Changes

- Updated dependencies [[`3428cd4`](https://github.com/genome-spy/genome-spy/commit/3428cd44466a024c266859208f82a36bad6cd770), [`1a2d54c`](https://github.com/genome-spy/genome-spy/commit/1a2d54c4451a297fe20cda447673e88aa81c6149), [`9685315`](https://github.com/genome-spy/genome-spy/commit/9685315993b593721c5ae6b63bfd5e1ef1711a02), [`482e9a1`](https://github.com/genome-spy/genome-spy/commit/482e9a1d42d5b6bb1c293737a9cf0b647f229f3e), [`0feddbb`](https://github.com/genome-spy/genome-spy/commit/0feddbb1d279b10f3cf6dd2e6f13ea3dcb91d275), [`c4a0701`](https://github.com/genome-spy/genome-spy/commit/c4a0701cfbe4be7f8dbe07321cc4a04c62edb446), [`ef5689d`](https://github.com/genome-spy/genome-spy/commit/ef5689d465b152ec5d4874901286fa55e9b226c3), [`e8aeae2`](https://github.com/genome-spy/genome-spy/commit/e8aeae207a71a869725393987dc32fe73db98e18), [`43e9661`](https://github.com/genome-spy/genome-spy/commit/43e96614fd405e7e699df03f6a91648c64966960), [`435721f`](https://github.com/genome-spy/genome-spy/commit/435721f53a4031107a979382cae3d1e0bc3bca84), [`be31682`](https://github.com/genome-spy/genome-spy/commit/be31682a6c8596f0d7342c28538bf00a19b19be4), [`435721f`](https://github.com/genome-spy/genome-spy/commit/435721f53a4031107a979382cae3d1e0bc3bca84), [`c5565d6`](https://github.com/genome-spy/genome-spy/commit/c5565d606cae8a129b67e798ef273269822120ad), [`074d741`](https://github.com/genome-spy/genome-spy/commit/074d741332f5c93265d761391df093f9cec4f22b), [`a126a14`](https://github.com/genome-spy/genome-spy/commit/a126a14490381c1ab8c346469eaec918bde67234), [`f7d7bd8`](https://github.com/genome-spy/genome-spy/commit/f7d7bd8c0efd120b0c3cfe9f337d06f832b7439a), [`8459b03`](https://github.com/genome-spy/genome-spy/commit/8459b03585b20fcb840cf2bc732479375a45198e), [`007d593`](https://github.com/genome-spy/genome-spy/commit/007d593020e40155e6db0cf6a6230b89152485d7), [`bdf3bcc`](https://github.com/genome-spy/genome-spy/commit/bdf3bcc08914c6f86e43d4e129690ab9ac26823f), [`d531c1f`](https://github.com/genome-spy/genome-spy/commit/d531c1faa8fa6d86652c9ae8645dfcdf499ab294), [`8bd96c8`](https://github.com/genome-spy/genome-spy/commit/8bd96c818fc403c8b5fe19317b495faf7282a77b), [`679b6b5`](https://github.com/genome-spy/genome-spy/commit/679b6b59dbb427bda3050fd8bca48c4fafb59557), [`d983873`](https://github.com/genome-spy/genome-spy/commit/d983873abaa5e21b8b7eb35e55221a6e9a19f3da), [`69a346d`](https://github.com/genome-spy/genome-spy/commit/69a346d64f5d37a9499d688f6d9f1fabfd12c882), [`69a346d`](https://github.com/genome-spy/genome-spy/commit/69a346d64f5d37a9499d688f6d9f1fabfd12c882), [`46dc40b`](https://github.com/genome-spy/genome-spy/commit/46dc40b8c4c551b532cd427dfef8097c339dd89c), [`0cf15c4`](https://github.com/genome-spy/genome-spy/commit/0cf15c46866119ae89aaeb75d3299607de5ebbb8), [`4788c08`](https://github.com/genome-spy/genome-spy/commit/4788c08b3b6b8c858eec87e689ab897cb0ffd690), [`608b6c2`](https://github.com/genome-spy/genome-spy/commit/608b6c254d2c1a15c1d376c48b4479141efdc626), [`febc402`](https://github.com/genome-spy/genome-spy/commit/febc402867c5e1a833d7b876c9909b0cb49d95b5), [`8a4075b`](https://github.com/genome-spy/genome-spy/commit/8a4075b9ca8b3294d2f543d802894bd6b3f3c478), [`8389096`](https://github.com/genome-spy/genome-spy/commit/83890960e0a955fff48fd7c76c8703d496c82546), [`1a2d54c`](https://github.com/genome-spy/genome-spy/commit/1a2d54c4451a297fe20cda447673e88aa81c6149), [`7e219a0`](https://github.com/genome-spy/genome-spy/commit/7e219a03442916d9c5042dd760a28f307d137ab7), [`ddd67a3`](https://github.com/genome-spy/genome-spy/commit/ddd67a36170b286fa1a2de952ef0201fbc5e873b), [`298123b`](https://github.com/genome-spy/genome-spy/commit/298123b87260c910f46ae7d0f6d0c469866f49cd), [`773e217`](https://github.com/genome-spy/genome-spy/commit/773e217732465d72f4a2b2f9ef22df78e2adcf2e), [`fd9dfb6`](https://github.com/genome-spy/genome-spy/commit/fd9dfb6d97139c1fa592895790e687b4fbf79573), [`a3fe658`](https://github.com/genome-spy/genome-spy/commit/a3fe6589cacb3c6650c5e78a0aca2544fab448ac), [`1bf9535`](https://github.com/genome-spy/genome-spy/commit/1bf9535058a17e06c94eb23265f14e33862bef5f), [`eb46b68`](https://github.com/genome-spy/genome-spy/commit/eb46b680824b5f12ffa251886fba0253c0b5f25d)]:
  - @genome-spy/core@1.3.0
  - @genome-spy/inspector@1.3.0

## 1.2.0

### Minor Changes

- The Playground now links loaded examples to the documentation pages that use
  them, opening the relevant section when needed. Links remain available while
  editing and after reloading the page. This bar replaces the base URL notice;
  relative data and import URLs continue to resolve against the loaded example's
  base URL. ([`de13048`](https://github.com/genome-spy/genome-spy/commit/de1304874a52c190f1862ca75765fdebbf034513)) [@tuner](https://github.com/tuner)
- Playground now underlines declarations responsible for missing encoding fields,
  missing static top-level `datum` fields, invalid expressions and interaction
  filters, invalid or duplicate parameter names, missing `push: "outer"` targets,
  and transform construction failures such as invalid regular expressions,
  alongside the existing data-loading diagnostics. Highlights follow formatting
  and disappear when the specification is corrected.
  Missing fields with spaces, punctuation, or escaped property names now report
  errors instead of silently producing empty plots.
  Missing flat fields in transform properties also highlight the affected property
  or array entry, including grouping, sorting, and lookup fields.

  Error displays and console reports include available specification locations.
  Playground shows the message and specification path in an error card with a
  "Show in editor" action. Data-loading failures retain their local indicators with
  added location context.

  Missing flat fields in encodings, transforms, and expressions now report an error
  on any processed row, including expression references inside guards and
  conditional branches. Ensure these fields are present in the input data or
  produced by an earlier transform. For optional values, include
  `null` (or `undefined` in JavaScript-provided data); use `isValid` when `null`
  should count as missing. Computed keys and nested properties retain their existing
  behavior.

  Embedding applications can use the `getSpecOrigin` option and
  `getSpecErrorLocation(error)` helper to connect errors to declarations in an
  editor or generated specification. This supports editor diagnostics and feedback
  for LLM agents that revise specifications. Data-loading reports include
  `errorLocation` when a processing failure identifies an encoding, expression, or
  transform, so embedders can point users to the declaration that needs correcting
  instead of the data URL. ([#558](https://github.com/genome-spy/genome-spy/pull/558)) [@tuner](https://github.com/tuner)

### Patch Changes

- Updated dependencies [[`b44200f`](https://github.com/genome-spy/genome-spy/commit/b44200fb16febf676685ba320a995bd3ed604f4f), [`4b23f16`](https://github.com/genome-spy/genome-spy/commit/4b23f166c8c122fec2e7a270a093f6276b5db9fa), [`74bbd7e`](https://github.com/genome-spy/genome-spy/commit/74bbd7e1315bf2d14c7f2f4b05d4e977170f74a1), [`b34836e`](https://github.com/genome-spy/genome-spy/commit/b34836e8319e844ccecbc713e4f4fb6b3403575f), [`3125069`](https://github.com/genome-spy/genome-spy/commit/3125069a70ebf9f76d26a425d8a774b1e258e2ab), [`b5128d8`](https://github.com/genome-spy/genome-spy/commit/b5128d8e3c0870529f5b9232222644be66303eea), [`5f6467a`](https://github.com/genome-spy/genome-spy/commit/5f6467aaedb01a7d4e183d6e53681642a98400a0), [`8277ae6`](https://github.com/genome-spy/genome-spy/commit/8277ae6ff8d8c22976de97ae8fc8024053df1f83), [`d455331`](https://github.com/genome-spy/genome-spy/commit/d455331f9876fae053076a9881b866ebd056917a), [`066ec03`](https://github.com/genome-spy/genome-spy/commit/066ec0306a06bdf7aa951ba028133bc75f0da110), [`5e87d39`](https://github.com/genome-spy/genome-spy/commit/5e87d39a8c10aa4433bed1e65b0a6febebf0bc10), [`bfc07d1`](https://github.com/genome-spy/genome-spy/commit/bfc07d182e915e7abdd083f9a582ac83814c46ee), [`dca83c3`](https://github.com/genome-spy/genome-spy/commit/dca83c3ae66046bea0371d2053ed33b87cfb2b75), [`835f932`](https://github.com/genome-spy/genome-spy/commit/835f93296f012217c071fdaeb75fe7889262a5f7), [`67601b9`](https://github.com/genome-spy/genome-spy/commit/67601b9e5042dbe5798f019089b2eaeb4ae5ef9d), [`54b41e0`](https://github.com/genome-spy/genome-spy/commit/54b41e021ef3196b79c897f6139cba62696195bf), [`22d005a`](https://github.com/genome-spy/genome-spy/commit/22d005a088ad0511cc17dae3b6fcbcf6b2bb7b60), [`f93a97d`](https://github.com/genome-spy/genome-spy/commit/f93a97ddfc363ae3f40866770024abe351b3c443), [`9ba7b2a`](https://github.com/genome-spy/genome-spy/commit/9ba7b2a59f265114e6999c2f187f108d25c00aa2), [`e362e1b`](https://github.com/genome-spy/genome-spy/commit/e362e1b0f3091c9372010538ea5c785f8f37798d)]:
  - @genome-spy/core@1.2.0
  - @genome-spy/inspector@1.2.0

## 1.1.1

### Patch Changes

- [`8039bf2`](https://github.com/genome-spy/genome-spy/commit/8039bf2b2f30fd516798c676d633ceebc1e3744c) Thanks [@tuner](https://github.com/tuner)! - Keep the Playground's Renderer and More menus beneath their buttons from the
  first frame, preventing a brief flash in the top-left corner. CSS anchor
  positioning follows the buttons and adjusts alignment to keep menus on screen.

- [`8039bf2`](https://github.com/genome-spy/genome-spy/commit/8039bf2b2f30fd516798c676d633ceebc1e3744c) Thanks [@tuner](https://github.com/tuner)! - Reclaim editor space with a collapsible Files dock in the Playground. Files starts closed, with an “Add data files” edge button for showing and hiding it, while input bindings stay visible. The dock initially opens 400 px wide or 300 px high. Missing datasets reveal the dock and upload prompt automatically, including when another example requires the same missing file, and switching layouts preserves the dock size and visibility. Dock resizing can give Files most of the workspace while retaining a small usable editor and scrolling input bindings.

  The right-edge button label reads from top to bottom with an upright icon and balanced padding inside the rail.

- [`a7f5a5d`](https://github.com/genome-spy/genome-spy/commit/a7f5a5dd9a39d706cce050d8e4db00c517793428) Thanks [@tuner](https://github.com/tuner)! - Give playground controls, tabs, example cards, and dialogs consistent system
  fonts, colors, and compact 4px corners. Preserve the blue toolbar and its title
  font, and leave the Inspector appearance unchanged. File tabs now support
  keyboard navigation.

- [`8039bf2`](https://github.com/genome-spy/genome-spy/commit/8039bf2b2f30fd516798c676d633ceebc1e3744c) Thanks [@tuner](https://github.com/tuner)! - Explain the Docs, Core, and App sections in the Playground example browser.
  Distinguish documentation examples from tests and experiments, and clarify that
  App examples cannot be viewed in the Playground.

- [`677d80b`](https://github.com/genome-spy/genome-spy/commit/677d80bc11f1c5aa6a7d31cd3e8bae0c2dd282f8) Thanks [@tuner](https://github.com/tuner)! - Add missing previews for eight Docs/Core examples and all seven App examples
  in the Playground gallery.

- [`9f3bc5e`](https://github.com/genome-spy/genome-spy/commit/9f3bc5e5f00f06ee7052ed479b50fdf06bfd2958) Thanks [@tuner](https://github.com/tuner)! - Keep split panel resize handles beneath the Examples gallery so they no longer
  highlight or intercept the pointer while browsing examples.

- [`27fefbd`](https://github.com/genome-spy/genome-spy/commit/27fefbd7f2d107d5008ff558c4d80b6f784c2fb4) Thanks [@tuner](https://github.com/tuner)! - Keep Playground split panels responsive after dragging their divider. Resizing
  the browser preserves the chosen pane proportions in both layouts, without
  leaving unused space or pushing content outside the window.

- [`fcad1ad`](https://github.com/genome-spy/genome-spy/commit/fcad1ad5c2f4e88082596b6d6f302f225d52cdf0) Thanks [@tuner](https://github.com/tuner)! - Keep the playground's Examples button accessible on narrow screens by moving
  secondary toolbar controls into a More menu and truncating the title when space
  is limited. The menu preserves access to layout, formatting, image export,
  renderer selection, Inspector, documentation, and releases.
- Updated dependencies [[`b578ad5`](https://github.com/genome-spy/genome-spy/commit/b578ad523d094544747cb7becbb851d0e29f1309), [`8bc6275`](https://github.com/genome-spy/genome-spy/commit/8bc6275066d3bdf84f21b5a08ccc8bdf280932be), [`b7dcc90`](https://github.com/genome-spy/genome-spy/commit/b7dcc906ed495c67bc5073eeb05244f9f68837a8), [`c9803b8`](https://github.com/genome-spy/genome-spy/commit/c9803b8ff9351d7bb20243276f063c08e539e9f6), [`5ef07e4`](https://github.com/genome-spy/genome-spy/commit/5ef07e41c68077e3bcfcf28e70991319f21bdc29)]:
  - @genome-spy/core@1.1.1
  - @genome-spy/inspector@1.1.1

## 1.1.0

### Patch Changes

- Updated dependencies [[`207a33d`](https://github.com/genome-spy/genome-spy/commit/207a33dcec890b5d50fea539e6e09772e22a470c), [`25a371b`](https://github.com/genome-spy/genome-spy/commit/25a371bde98ed97d57450f2a08ae07c6612ae502), [`9e8a8d9`](https://github.com/genome-spy/genome-spy/commit/9e8a8d905bb0f21c6bf2f8a721c96e432e95b8b6)]:
  - @genome-spy/core@1.1.0
  - @genome-spy/inspector@1.1.0

All notable changes to this project will be documented in this file.
See [Conventional Commits](https://conventionalcommits.org) for commit guidelines.

## [1.0.0](https://github.com/genome-spy/genome-spy/compare/v0.90.0...v1.0.0) (2026-10-01)

**Note:** Version bump only for package @genome-spy/playground

## [0.90.0](https://github.com/genome-spy/genome-spy/compare/v0.89.0...v0.90.0) (2026-10-01)

**Note:** Version bump only for package @genome-spy/playground

## [0.89.0](https://github.com/genome-spy/genome-spy/compare/v0.88.1...v0.89.0) (2026-09-25)

### Features

- add versioned schema workflow ([#539](https://github.com/genome-spy/genome-spy/issues/539)) ([8878a3b](https://github.com/genome-spy/genome-spy/commit/8878a3b468bd8746f58d9341b30639fc9f944209)) by @tuner

## [0.88.1](https://github.com/genome-spy/genome-spy/compare/v0.88.0...v0.88.1) (2026-09-16)

### Bug Fixes

- **playground:** improve search metadata ([b5bd566](https://github.com/genome-spy/genome-spy/commit/b5bd566e64434156699a606dbfdcbc0ac27acaa9)) by @tuner

## [0.88.0](https://github.com/genome-spy/genome-spy/compare/v0.87.0...v0.88.0) (2026-09-15)

**Note:** Version bump only for package @genome-spy/playground

## [0.87.0](https://github.com/genome-spy/genome-spy/compare/v0.86.0...v0.87.0) (2026-09-08)

**Note:** Version bump only for package @genome-spy/playground

## [0.86.0](https://github.com/genome-spy/genome-spy/compare/v0.85.0...v0.86.0) (2026-09-03)

### Bug Fixes

- **playground:** avoid racing embeds for missing uploads ([2f3959c](https://github.com/genome-spy/genome-spy/commit/2f3959c51c06df227720c26851b6d06018312a0a)) by @tuner

### Features

- **playground:** add renderer selection with experimental WebGPU preview ([fea8da5](https://github.com/genome-spy/genome-spy/commit/fea8da50d4118949727620a266e42b97b43f9dc3)) by @tuner
- **webgpu:** add development-only WebGPU renderer ([#479](https://github.com/genome-spy/genome-spy/issues/479)) ([6538841](https://github.com/genome-spy/genome-spy/commit/6538841d9be276db7d3536dadf84644ae0ec9707)), closes [hi#zoom](https://github.com/hi/issues/zoom) [hi#cardinality](https://github.com/hi/issues/cardinality) [hi#count](https://github.com/hi/issues/count) [#362](https://github.com/genome-spy/genome-spy/issues/362) by @tuner

## [0.85.0](https://github.com/genome-spy/genome-spy/compare/v0.84.0...v0.85.0) (2026-08-19)

**Note:** Version bump only for package @genome-spy/playground

## [0.84.0](https://github.com/genome-spy/genome-spy/compare/v0.83.1...v0.84.0) (2026-08-11)

### Features

- **playground:** add bound input panel ([44bb962](https://github.com/genome-spy/genome-spy/commit/44bb96279d8600a4346cffc0fd58506a78150de3)) by @tuner
- **playground:** add image export dialog ([4df889f](https://github.com/genome-spy/genome-spy/commit/4df889f1754752949ce68556f78cf695e0855ede)) by @tuner
- **playground:** migrate editor to CodeMirror ([f8e7462](https://github.com/genome-spy/genome-spy/commit/f8e74625ada75932098b4723f2c4525fa4633d18)) by @tuner
- **playground:** redesign toolbar buttons ([2c7733c](https://github.com/genome-spy/genome-spy/commit/2c7733c8838ce4ab50f5c9ff4ac0a92c4d11f024)) by @tuner

## [0.83.1](https://github.com/genome-spy/genome-spy/compare/v0.83.0...v0.83.1) (2026-08-06)

**Note:** Version bump only for package @genome-spy/playground

## [0.83.0](https://github.com/genome-spy/genome-spy/compare/v0.82.0...v0.83.0) (2026-08-06)

**Note:** Version bump only for package @genome-spy/playground

## [0.82.0](https://github.com/genome-spy/genome-spy/compare/v0.81.0...v0.82.0) (2026-08-03)

**Note:** Version bump only for package @genome-spy/playground

## [0.81.0](https://github.com/genome-spy/genome-spy/compare/v0.80.0...v0.81.0) (2026-07-27)

### Features

- **core:** add lexically scoped named datasets ([#442](https://github.com/genome-spy/genome-spy/issues/442)) ([b0b1c51](https://github.com/genome-spy/genome-spy/commit/b0b1c516d72f0d6bbd48137020d43d55f6103e15)) by @tuner

## [0.80.0](https://github.com/genome-spy/genome-spy/compare/v0.79.1...v0.80.0) (2026-07-02)

### Bug Fixes

- **inspector:** use embed debug host ([9c12121](https://github.com/genome-spy/genome-spy/commit/9c12121a6882b7e047e2bc6f9a57a9ceed7223a3)) by @tuner

## [0.79.1](https://github.com/genome-spy/genome-spy/compare/v0.79.0...v0.79.1) (2026-06-26)

**Note:** Version bump only for package @genome-spy/playground

## [0.79.0](https://github.com/genome-spy/genome-spy/compare/v0.78.0...v0.79.0) (2026-06-26)

### Features

- **inspector:** add GenomeSpy runtime inspector ([#425](https://github.com/genome-spy/genome-spy/issues/425)) ([0151c5d](https://github.com/genome-spy/genome-spy/commit/0151c5db16b825af760a9fbedb3a4f4df838c7a1)) by @tuner

## [0.78.0](https://github.com/genome-spy/genome-spy/compare/v0.77.0...v0.78.0) (2026-06-11)

**Note:** Version bump only for package @genome-spy/playground

## [0.77.0](https://github.com/genome-spy/genome-spy/compare/v0.76.0...v0.77.0) (2026-06-04)

**Note:** Version bump only for package @genome-spy/playground

## [0.76.0](https://github.com/genome-spy/genome-spy/compare/v0.75.0...v0.76.0) (2026-05-25)

**Note:** Version bump only for package @genome-spy/playground

## [0.75.0](https://github.com/genome-spy/genome-spy/compare/v0.74.0...v0.75.0) (2026-03-27)

**Note:** Version bump only for package @genome-spy/playground

## [0.74.0](https://github.com/genome-spy/genome-spy/compare/v0.73.0...v0.74.0) (2026-03-24)

**Note:** Version bump only for package @genome-spy/playground

## [0.73.0](https://github.com/genome-spy/genome-spy/compare/v0.72.0...v0.73.0) (2026-03-12)

### Features

- reorganize shared examples across docs, playground, and screenshot tooling ([#354](https://github.com/genome-spy/genome-spy/issues/354)) ([0be3e10](https://github.com/genome-spy/genome-spy/commit/0be3e10e4e7bcd3b57dc803e65934d0bcb23008a)) by @tuner

## [0.72.0](https://github.com/genome-spy/genome-spy/compare/v0.71.0...v0.72.0) (2026-02-25)

**Note:** Version bump only for package @genome-spy/playground

## [0.71.0](https://github.com/genome-spy/genome-spy/compare/v0.70.0...v0.71.0) (2026-02-24)

**Note:** Version bump only for package @genome-spy/playground

## [0.70.0](https://github.com/genome-spy/genome-spy/compare/v0.69.1...v0.70.0) (2026-02-17)

**Note:** Version bump only for package @genome-spy/playground

## [0.69.1](https://github.com/genome-spy/genome-spy/compare/v0.69.0...v0.69.1) (2026-02-12)

**Note:** Version bump only for package @genome-spy/playground

## [0.69.0](https://github.com/genome-spy/genome-spy/compare/v0.68.0...v0.69.0) (2026-02-12)

**Note:** Version bump only for package @genome-spy/playground

## [0.68.0](https://github.com/genome-spy/genome-spy/compare/v0.67.0...v0.68.0) (2026-02-09)

**Note:** Version bump only for package @genome-spy/playground

## [0.67.0](https://github.com/genome-spy/genome-spy/compare/v0.66.1...v0.67.0) (2026-01-21)

**Note:** Version bump only for package @genome-spy/playground

## [0.66.1](https://github.com/genome-spy/genome-spy/compare/v0.66.0...v0.66.1) (2026-01-19)

**Note:** Version bump only for package @genome-spy/playground

## [0.66.0](https://github.com/genome-spy/genome-spy/compare/v0.65.0...v0.66.0) (2026-01-19)

**Note:** Version bump only for package @genome-spy/playground

## [0.65.0](https://github.com/genome-spy/genome-spy/compare/v0.64.0...v0.65.0) (2026-01-14)

**Note:** Version bump only for package @genome-spy/playground

## [0.64.0](https://github.com/genome-spy/genome-spy/compare/v0.63.0...v0.64.0) (2025-11-27)

**Note:** Version bump only for package @genome-spy/playground

## [0.63.0](https://github.com/genome-spy/genome-spy/compare/v0.62.2...v0.63.0) (2025-06-27)

**Note:** Version bump only for package @genome-spy/playground

## [0.62.2](https://github.com/genome-spy/genome-spy/compare/v0.62.1...v0.62.2) (2025-06-25)

**Note:** Version bump only for package @genome-spy/playground

## [0.62.1](https://github.com/genome-spy/genome-spy/compare/v0.62.0...v0.62.1) (2025-06-25)

**Note:** Version bump only for package @genome-spy/playground

## [0.62.0](https://github.com/genome-spy/genome-spy/compare/v0.61.1...v0.62.0) (2025-06-25)

**Note:** Version bump only for package @genome-spy/playground

## [0.61.1](https://github.com/genome-spy/genome-spy/compare/v0.61.0...v0.61.1) (2025-06-16)

**Note:** Version bump only for package @genome-spy/playground

## [0.61.0](https://github.com/genome-spy/genome-spy/compare/v0.60.1...v0.61.0) (2025-06-16)

**Note:** Version bump only for package @genome-spy/playground

## [0.60.1](https://github.com/genome-spy/genome-spy/compare/v0.60.0...v0.60.1) (2025-06-12)

**Note:** Version bump only for package @genome-spy/playground

## [0.60.0](https://github.com/genome-spy/genome-spy/compare/v0.59.0...v0.60.0) (2025-06-12)

**Note:** Version bump only for package @genome-spy/playground

## [0.59.0](https://github.com/genome-spy/genome-spy/compare/v0.58.3...v0.59.0) (2025-02-13)

**Note:** Version bump only for package @genome-spy/playground

## [0.58.1](https://github.com/genome-spy/genome-spy/compare/v0.58.0...v0.58.1) (2024-12-10)

**Note:** Version bump only for package @genome-spy/playground

## [0.58.0](https://github.com/genome-spy/genome-spy/compare/v0.57.0...v0.58.0) (2024-12-07)

### Features

- **playground:** add favicon ([dc07dec](https://github.com/genome-spy/genome-spy/commit/dc07decb010f10d48809765236c6b9b50b8eafe3)) by @tuner

## [0.57.0](https://github.com/genome-spy/genome-spy/compare/v0.56.1...v0.57.0) (2024-11-28)

### Bug Fixes

- **playground:** file datatable styling ([18724bc](https://github.com/genome-spy/genome-spy/commit/18724bcf801e0c4b229d2a0a2dbd0d27e6d36981)) by @tuner

### Features

- **playground:** add "Format code" tool button ([861c0c9](https://github.com/genome-spy/genome-spy/commit/861c0c90f5652090050322ef14510b9806ca0391)) by @tuner
- **playground:** format using prettier ([6be263d](https://github.com/genome-spy/genome-spy/commit/6be263d3d2152730296404afdc42e8e850d2de8d)) by @tuner
- **playground:** resizeable panels ([a192431](https://github.com/genome-spy/genome-spy/commit/a1924310d53777f9f74a5bffb666c4295ea0f99b)) by @tuner

## [0.56.1](https://github.com/genome-spy/genome-spy/compare/v0.56.0...v0.56.1) (2024-08-21)

**Note:** Version bump only for package @genome-spy/playground

## [0.56.0](https://github.com/genome-spy/genome-spy/compare/v0.55.0...v0.56.0) (2024-08-20)

**Note:** Version bump only for package @genome-spy/playground

## [0.55.0](https://github.com/genome-spy/genome-spy/compare/v0.54.0...v0.55.0) (2024-08-12)

**Note:** Version bump only for package @genome-spy/playground

## [0.54.0](https://github.com/genome-spy/genome-spy/compare/v0.53.1...v0.54.0) (2024-08-06)

**Note:** Version bump only for package @genome-spy/playground

## [0.53.1](https://github.com/genome-spy/genome-spy/compare/v0.53.0...v0.53.1) (2024-05-16)

**Note:** Version bump only for package @genome-spy/playground

## [0.53.0](https://github.com/genome-spy/genome-spy/compare/v0.52.0...v0.53.0) (2024-05-16)

**Note:** Version bump only for package @genome-spy/playground

## [0.52.0](https://github.com/genome-spy/genome-spy/compare/v0.51.0...v0.52.0) (2024-04-26)

**Note:** Version bump only for package @genome-spy/playground

## [0.51.0](https://github.com/genome-spy/genome-spy/compare/v0.50.2...v0.51.0) (2024-03-26)

**Note:** Version bump only for package @genome-spy/playground

## [0.50.2](https://github.com/genome-spy/genome-spy/compare/v0.50.1...v0.50.2) (2024-03-22)

**Note:** Version bump only for package @genome-spy/playground

## [0.50.1](https://github.com/genome-spy/genome-spy/compare/v0.50.0...v0.50.1) (2024-03-14)

**Note:** Version bump only for package @genome-spy/playground

## [0.50.0](https://github.com/genome-spy/genome-spy/compare/v0.49.0...v0.50.0) (2024-03-08)

**Note:** Version bump only for package @genome-spy/playground

## [0.49.0](https://github.com/genome-spy/genome-spy/compare/v0.48.2...v0.49.0) (2024-03-06)

**Note:** Version bump only for package @genome-spy/playground

## [0.48.2](https://github.com/genome-spy/genome-spy/compare/v0.48.1...v0.48.2) (2024-02-22)

**Note:** Version bump only for package @genome-spy/playground

## [0.48.1](https://github.com/genome-spy/genome-spy/compare/v0.48.0...v0.48.1) (2024-02-20)

**Note:** Version bump only for package @genome-spy/playground

## [0.48.0](https://github.com/genome-spy/genome-spy/compare/v0.47.0...v0.48.0) (2024-02-20)

**Note:** Version bump only for package @genome-spy/playground

## [0.47.0](https://github.com/genome-spy/genome-spy/compare/v0.46.1...v0.47.0) (2024-02-16)

### Features

- **core:** add `powerPreference` to embed options ([f3af4a0](https://github.com/genome-spy/genome-spy/commit/f3af4a04c759eab992f362ab02644d94ed819da9))

## [0.46.1](https://github.com/genome-spy/genome-spy/compare/v0.46.0...v0.46.1) (2024-02-13)

**Note:** Version bump only for package @genome-spy/playground

## [0.46.0](https://github.com/genome-spy/genome-spy/compare/v0.45.0...v0.46.0) (2024-02-12)

**Note:** Version bump only for package @genome-spy/playground

## [0.45.0](https://github.com/genome-spy/genome-spy/compare/v0.44.0...v0.45.0) (2024-02-08)

**Note:** Version bump only for package @genome-spy/playground

## [0.44.0](https://github.com/genome-spy/genome-spy/compare/v0.43.3...v0.44.0) (2024-01-30)

**Note:** Version bump only for package @genome-spy/playground

## [0.43.3](https://github.com/genome-spy/genome-spy/compare/v0.43.2...v0.43.3) (2024-01-22)

**Note:** Version bump only for package @genome-spy/playground

## [0.43.2](https://github.com/genome-spy/genome-spy/compare/v0.43.1...v0.43.2) (2024-01-19)

**Note:** Version bump only for package @genome-spy/playground

## [0.43.1](https://github.com/genome-spy/genome-spy/compare/v0.43.0...v0.43.1) (2024-01-18)

**Note:** Version bump only for package @genome-spy/playground

## [0.43.0](https://github.com/genome-spy/genome-spy/compare/v0.42.2...v0.43.0) (2024-01-16)

**Note:** Version bump only for package @genome-spy/playground

## [0.42.2](https://github.com/genome-spy/genome-spy/compare/v0.42.1...v0.42.2) (2024-01-12)

**Note:** Version bump only for package @genome-spy/playground

## [0.42.1](https://github.com/genome-spy/genome-spy/compare/v0.42.0...v0.42.1) (2024-01-12)

**Note:** Version bump only for package @genome-spy/playground

## [0.42.0](https://github.com/genome-spy/genome-spy/compare/v0.41.0...v0.42.0) (2024-01-11)

**Note:** Version bump only for package @genome-spy/playground

## [0.41.0](https://github.com/genome-spy/genome-spy/compare/v0.40.0...v0.41.0) (2023-12-20)

**Note:** Version bump only for package @genome-spy/playground

## [0.40.0](https://github.com/genome-spy/genome-spy/compare/v0.39.0...v0.40.0) (2023-12-18)

**Note:** Version bump only for package @genome-spy/playground

## [0.39.0](https://github.com/genome-spy/genome-spy/compare/v0.38.0...v0.39.0) (2023-12-12)

**Note:** Version bump only for package @genome-spy/playground

## [0.38.0](https://github.com/genome-spy/genome-spy/compare/v0.37.4...v0.38.0) (2023-11-24)

### Bug Fixes

- **playground:** oscillating sizes when panel layout is changed ([1d60d43](https://github.com/genome-spy/genome-spy/commit/1d60d43d884e65c507236a2fee038fd0a7d0d844)), closes [#186](https://github.com/genome-spy/genome-spy/issues/186)

## [0.37.4](https://github.com/genome-spy/genome-spy/compare/v0.37.3...v0.37.4) (2023-11-07)

**Note:** Version bump only for package @genome-spy/playground

## [0.37.3](https://github.com/genome-spy/genome-spy/compare/v0.37.2...v0.37.3) (2023-11-07)

**Note:** Version bump only for package @genome-spy/playground

## [0.37.2](https://github.com/genome-spy/genome-spy/compare/v0.37.1...v0.37.2) (2023-09-29)

**Note:** Version bump only for package @genome-spy/playground

## [0.37.1](https://github.com/genome-spy/genome-spy/compare/v0.37.0...v0.37.1) (2023-09-28)

**Note:** Version bump only for package @genome-spy/playground

## [0.37.0](https://github.com/genome-spy/genome-spy/compare/v0.36.1...v0.37.0) (2023-09-28)

**Note:** Version bump only for package @genome-spy/playground

## [0.36.1](https://github.com/genome-spy/genome-spy/compare/v0.36.0...v0.36.1) (2023-08-28)

### Bug Fixes

- **playground:** improve layout on mobile devices ([f73ea49](https://github.com/genome-spy/genome-spy/commit/f73ea49bb7bfc50f48af01850fd3b8407d741585))
- **playground:** prevent word wrapping in toolbar ([7506731](https://github.com/genome-spy/genome-spy/commit/7506731e5bd58ec2bd7398e18e3e25ba219f41b2))

## [0.36.0](https://github.com/genome-spy/genome-spy/compare/v0.35.0...v0.36.0) (2023-08-18)

### Features

- **playground:** allow loading specs from urls ([2ae7118](https://github.com/genome-spy/genome-spy/commit/2ae7118fdfb4fd0f0936189252bf0ca204a23df9))
- **playground:** link the bowtie to the website ([e9d394b](https://github.com/genome-spy/genome-spy/commit/e9d394b612da56126cb31e6dc4c80c17f2ad6194))
- **playground:** show title/description in toolbar ([8d2f537](https://github.com/genome-spy/genome-spy/commit/8d2f5379cb087ffe4a8b35e4841353835a4a5351))

## [0.35.0](https://github.com/genome-spy/genome-spy/compare/v0.34.0...v0.35.0) (2023-08-16)

**Note:** Version bump only for package @genome-spy/playground

## [0.34.0](https://github.com/genome-spy/genome-spy/compare/v0.33.0...v0.34.0) (2023-06-16)

**Note:** Version bump only for package @genome-spy/playground

## [0.33.0](https://github.com/genome-spy/genome-spy/compare/v0.32.2...v0.33.0) (2023-06-07)

**Note:** Version bump only for package @genome-spy/playground

## [0.32.2](https://github.com/genome-spy/genome-spy/compare/v0.32.1...v0.32.2) (2023-05-24)

**Note:** Version bump only for package @genome-spy/playground

## [0.32.1](https://github.com/genome-spy/genome-spy/compare/v0.32.0...v0.32.1) (2023-05-23)

**Note:** Version bump only for package @genome-spy/playground

## [0.32.0](https://github.com/genome-spy/genome-spy/compare/v0.31.2...v0.32.0) (2023-05-22)

**Note:** Version bump only for package @genome-spy/playground

## [0.31.2](https://github.com/genome-spy/genome-spy/compare/v0.31.1...v0.31.2) (2023-05-09)

**Note:** Version bump only for package @genome-spy/playground

## [0.31.1](https://github.com/genome-spy/genome-spy/compare/v0.31.0...v0.31.1) (2023-05-09)

**Note:** Version bump only for package @genome-spy/playground

## [0.31.0](https://github.com/genome-spy/genome-spy/compare/v0.30.3...v0.31.0) (2023-05-09)

**Note:** Version bump only for package @genome-spy/playground

## [0.30.3](https://github.com/tuner/genome-spy/compare/v0.30.2...v0.30.3) (2023-05-03)

**Note:** Version bump only for package @genome-spy/playground

## [0.30.2](https://github.com/tuner/genome-spy/compare/v0.30.1...v0.30.2) (2023-04-28)

**Note:** Version bump only for package @genome-spy/playground

## [0.30.1](https://github.com/tuner/genome-spy/compare/v0.30.0...v0.30.1) (2023-04-28)

**Note:** Version bump only for package @genome-spy/playground

## [0.30.0](https://github.com/tuner/genome-spy/compare/v0.29.0...v0.30.0) (2023-04-21)

**Note:** Version bump only for package @genome-spy/playground

## [0.29.0](https://github.com/tuner/genome-spy/compare/v0.28.5...v0.29.0) (2023-03-24)

**Note:** Version bump only for package @genome-spy/playground

## [0.28.3](https://github.com/tuner/genome-spy/compare/v0.28.2...v0.28.3) (2023-03-09)

**Note:** Version bump only for package @genome-spy/playground

## [0.28.2](https://github.com/tuner/genome-spy/compare/v0.28.1...v0.28.2) (2023-03-09)

**Note:** Version bump only for package @genome-spy/playground

## [0.28.1](https://github.com/tuner/genome-spy/compare/v0.28.0...v0.28.1) (2023-03-07)

**Note:** Version bump only for package @genome-spy/playground

## [0.28.0](https://github.com/tuner/genome-spy/compare/v0.27.1...v0.28.0) (2023-03-07)

**Note:** Version bump only for package @genome-spy/playground

## [0.27.0](https://github.com/tuner/genome-spy/compare/v0.26.1...v0.27.0) (2022-11-03)

**Note:** Version bump only for package @genome-spy/playground

## [0.26.0](https://github.com/tuner/genome-spy/compare/v0.25.1...v0.26.0) (2022-10-24)

**Note:** Version bump only for package @genome-spy/playground

## [0.25.1](https://github.com/tuner/genome-spy/compare/v0.25.0...v0.25.1) (2022-10-13)

**Note:** Version bump only for package @genome-spy/playground

## [0.25.0](https://github.com/tuner/genome-spy/compare/v0.24.2...v0.25.0) (2022-10-12)

### Features

- dynamic named data ([#132](https://github.com/tuner/genome-spy/issues/132)) ([b60f7f0](https://github.com/tuner/genome-spy/commit/b60f7f002944103e65f33844bdf66e3c6f2bf059))

## [0.24.2](https://github.com/tuner/genome-spy/compare/v0.24.1...v0.24.2) (2022-10-04)

**Note:** Version bump only for package @genome-spy/playground

## [0.24.0](https://github.com/tuner/genome-spy/compare/v0.23.0...v0.24.0) (2022-09-07)

**Note:** Version bump only for package @genome-spy/playground

## [0.23.0](https://github.com/tuner/genome-spy/compare/v0.22.1...v0.23.0) (2022-08-09)

**Note:** Version bump only for package @genome-spy/playground

## [0.22.1](https://github.com/tuner/genome-spy/compare/v0.22.0...v0.22.1) (2022-06-01)

**Note:** Version bump only for package @genome-spy/playground

## [0.22.0](https://github.com/tuner/genome-spy/compare/v0.21.0...v0.22.0) (2022-05-31)

**Note:** Version bump only for package @genome-spy/playground

## [0.21.0](https://github.com/tuner/genome-spy/compare/v0.20.0...v0.21.0) (2022-05-24)

**Note:** Version bump only for package @genome-spy/playground

## [0.20.0](https://github.com/tuner/genome-spy/compare/v0.19.1...v0.20.0) (2022-05-11)

**Note:** Version bump only for package @genome-spy/playground

## [0.19.1](https://github.com/tuner/genome-spy/compare/v0.19.0...v0.19.1) (2022-04-11)

### Bug Fixes

- **playground:** import default spec properly. Fixes [#94](https://github.com/tuner/genome-spy/issues/94) ([0514a10](https://github.com/tuner/genome-spy/commit/0514a1045e1b06f990983ce51150ebd65c402325))

## [0.19.0](https://github.com/tuner/genome-spy/compare/v0.18.1...v0.19.0) (2022-03-28)

**Note:** Version bump only for package @genome-spy/playground

## [0.18.1](https://github.com/tuner/genome-spy/compare/v0.18.0...v0.18.1) (2022-02-10)

**Note:** Version bump only for package @genome-spy/playground

## [0.18.0](https://github.com/tuner/genome-spy/compare/v0.17.1...v0.18.0) (2022-02-10)

### Features

- **playground:** validate spec using JSON schema ([#87](https://github.com/tuner/genome-spy/issues/87)) ([d6fc84c](https://github.com/tuner/genome-spy/commit/d6fc84c7c090931c96b8e571701249090a03f49e))

## [0.17.0](https://github.com/tuner/genome-spy/compare/v0.16.0...v0.17.0) (2022-01-21)

**Note:** Version bump only for package @genome-spy/playground

## [0.16.0](https://github.com/tuner/genome-spy/compare/v0.15.0...v0.16.0) (2021-12-20)

**Note:** Version bump only for package @genome-spy/playground

## [0.15.0](https://github.com/tuner/genome-spy/compare/v0.14.2...v0.15.0) (2021-11-25)

### Bug Fixes

- **playground:** put genomespy into a scrollable viewport ([e43ea76](https://github.com/tuner/genome-spy/commit/e43ea76e1cb2f1cf11b9cd0e977ce05ffd4ae217))

### Features

- **playground:** add version number to toolbar ([e79551d](https://github.com/tuner/genome-spy/commit/e79551d1111e250dc94db4678a0822615d7864bb))
- **playground:** replace CodeMirror 5 with Monaco ([#64](https://github.com/tuner/genome-spy/issues/64)) ([2f20957](https://github.com/tuner/genome-spy/commit/2f20957139385914091bd11ebc95510f80a3fad4))

## [0.14.2](https://github.com/tuner/genome-spy/compare/v0.14.1...v0.14.2) (2021-11-24)

### Bug Fixes

- **playground:** indent selection with tab ([a01c2a8](https://github.com/tuner/genome-spy/commit/a01c2a85dcad66ea7c069b084d792870d9d682e9))

## [0.14.1](https://github.com/tuner/genome-spy/compare/v0.14.0...v0.14.1) (2021-11-23)

**Note:** Version bump only for package @genome-spy/playground

## [0.14.0](https://github.com/tuner/genome-spy/compare/v0.13.0...v0.14.0) (2021-11-23)

### Features

- split GenomeSpy "core" and "app" into separate, scoped npm packages ([#62](https://github.com/tuner/genome-spy/issues/62)) ([f3efe78](https://github.com/tuner/genome-spy/commit/f3efe783961a416d8b12b96d563a963b87829dfa))

## [0.13.0](https://github.com/tuner/genome-spy/compare/v0.12.1...v0.13.0) (2021-11-22)

**Note:** Version bump only for package genome-spy-playground

## [0.12.1](https://github.com/tuner/genome-spy/compare/v0.12.0...v0.12.1) (2021-11-18)

**Note:** Version bump only for package genome-spy-playground

## [0.12.0](https://github.com/tuner/genome-spy/compare/v0.11.0...v0.12.0) (2021-11-16)

**Note:** Version bump only for package genome-spy-playground

## [0.11.0](https://github.com/tuner/genome-spy/compare/v0.10.0...v0.11.0) (2021-11-08)

**Note:** Version bump only for package genome-spy-playground

## [0.10.0](https://github.com/tuner/genome-spy/compare/v0.9.0...v0.10.0) (2021-11-02)

**Note:** Version bump only for package genome-spy-playground

## [0.9.0](https://github.com/tuner/genome-spy/compare/v0.8.0...v0.9.0) (2021-10-21)

**Note:** Version bump only for package genome-spy-playground

## [0.8.0](https://github.com/tuner/genome-spy/compare/v0.7.0...v0.8.0) (2021-10-20)

**Note:** Version bump only for package genome-spy-playground

## [0.7.0](https://github.com/tuner/genome-spy/compare/v0.6.0...v0.7.0) (2021-10-14)

**Note:** Version bump only for package genome-spy-playground

## [0.6.0](https://github.com/tuner/genome-spy/compare/v0.5.3...v0.6.0) (2021-09-28)

**Note:** Version bump only for package genome-spy-playground

## [0.5.3](https://github.com/tuner/genome-spy/compare/v0.5.2...v0.5.3) (2021-09-26)

**Note:** Version bump only for package genome-spy-playground

## [0.5.2](https://github.com/tuner/genome-spy/compare/v0.5.1...v0.5.2) (2021-09-20)

**Note:** Version bump only for package genome-spy-playground

## [0.5.1](https://github.com/tuner/genome-spy/compare/v0.5.0...v0.5.1) (2021-09-18)

**Note:** Version bump only for package genome-spy-playground

## [0.5.0](https://github.com/tuner/genome-spy/compare/v0.4.0...v0.5.0) (2021-09-17)

**Note:** Version bump only for package genome-spy-playground

## [0.4.0](https://github.com/tuner/genome-spy/compare/v0.3.0...v0.4.0) (2021-08-26)

**Note:** Version bump only for package genome-spy-playground

## [0.3.0](https://github.com/tuner/genome-spy/compare/v0.2.0...v0.3.0) (2021-08-20)

**Note:** Version bump only for package genome-spy-playground

## [0.2.0](https://github.com/tuner/genome-spy/compare/v0.1.7...v0.2.0) (2021-08-20)

**Note:** Version bump only for package genome-spy-playground
