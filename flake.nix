# `nix develop` to enter the devShell
{
  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";
    flake-utils.url = "github:numtide/flake-utils";
    flake-parts.url = "github:hercules-ci/flake-parts";
    foundry.url = "github:shazow/foundry.nix/monthly";
    rust-overlay.url = "github:oxalica/rust-overlay";
    zig-overlay.url = "github:mitchellh/zig-overlay";
  };

  outputs = { nixpkgs, flake-utils, foundry, rust-overlay, zig-overlay, ... }:
    flake-utils.lib.eachDefaultSystem (system:
      let pkgs = import nixpkgs {
        inherit system;
        overlays = [
          foundry.overlay
          rust-overlay.overlays.default
          zig-overlay.overlays.default
        ];
      };
      # The locked nixpkgs predates Node 26 and pnpm 12. Use the upstream
      # binaries matching the same pins as CI on all four default systems.
      nodeVersion = pkgs.lib.removeSuffix "\n" (builtins.readFile ./.nvmrc);
      pnpmVersion = pkgs.lib.removePrefix "pnpm@" (builtins.fromJSON (builtins.readFile ./package.json)).packageManager;
      platform = {
        aarch64-darwin = {
          target = "darwin-arm64";
          nodeHash = "61736b6519adcc3142aba5a7cffe0763cd750f96b58a27ea4c95f109d9fe6515";
          pnpmHash = "sha512-rnNTOxN6qZ+RfaJ6Dzz9DYBJ+RAL5vsnpOQMhUMZEreDoi1HRQrGKTQkPSFh9heSIOpsDEULIe0pejVuWx1kBA==";
        };
        x86_64-darwin = {
          target = "darwin-x64";
          nodeHash = "e03baed9ebdf74d98987bff133984d3546458ace517fe6669c6e995ff0c61a32";
          pnpmHash = "sha512-Fo0assAvE6GwhIs1T5G85y66SEpJnZlSxKMvE1FhF7HZK8SI+jP17iZZ1iBSJerhrG3sRbmXAdxPADRWVfXDzg==";
        };
        aarch64-linux = {
          target = "linux-arm64";
          nodeHash = "445cbe20f8dd106dabd470c81bcb0f7758684dac81dc2b68dffcb8af6de927b5";
          pnpmHash = "sha512-3SiAKy6D4+Fs7jy3xNIdL1bt1Ag9DD8K5FGBhEV5ouMZXJ8XBcBEdqZrdypwoU3r58m/nd9qy9pRkaMwnapeRg==";
        };
        x86_64-linux = {
          target = "linux-x64";
          nodeHash = "1866b4e5a0116e006cdffd40c32980429760613406df18fa5e8900efd0a662cd";
          pnpmHash = "sha512-WMPwIwsKex7d1yHcJt+cbaDV3cgqG26kVf3+0D4lk0UbjdPwi2OpTh2lj7XaeC9yLvcY4ymwwDaK6P+TLrP5aQ==";
        };
      }.${system};
      pnpmArchive = pkgs.fetchurl {
        url = "https://registry.npmjs.org/@pnpm/exe.${platform.target}/-/exe.${platform.target}-${pnpmVersion}.tgz";
        hash = platform.pnpmHash;
      };
      nodeTools = pkgs.stdenv.mkDerivation {
        pname = "tevm-node-tools";
        version = "${nodeVersion}-pnpm-${pnpmVersion}";
        src = pkgs.fetchurl {
          url = "https://nodejs.org/dist/v${nodeVersion}/node-v${nodeVersion}-${platform.target}.tar.gz";
          sha256 = platform.nodeHash;
        };
        nativeBuildInputs = pkgs.lib.optionals pkgs.stdenv.isLinux [ pkgs.autoPatchelfHook ];
        buildInputs = pkgs.lib.optionals pkgs.stdenv.isLinux [ pkgs.stdenv.cc.cc.lib ];
        dontConfigure = true;
        dontBuild = true;
        dontStrip = true;
        installPhase = ''
          mkdir -p "$out"
          cp -R bin include lib share "$out/"
          tar -xzf ${pnpmArchive} -C "$out/bin" --strip-components=1 package/pnpm
          chmod +x "$out/bin/pnpm"
          for alias in pn pnpx pnx; do ln -s pnpm "$out/bin/$alias"; done
        '';
        doInstallCheck = true;
        installCheckPhase = ''
          export HOME="$TMPDIR" PATH="$out/bin:$PATH"
          test "$(node --version)" = "v${nodeVersion}"
          test "$(pnpm --version)" = "${pnpmVersion}"
          npm --version
        '';
      };
    in {
      devShells.default = pkgs.mkShell {
        buildInputs = [
          nodeTools
          pkgs.bun
          pkgs.foundry-bin
          pkgs.rust-bin.stable.latest.default # or pkgs.rust-bin.beta.latest.default
          zig-overlay.packages.${system}.master # Use the latest master build of Zig
        ];

        shellHook = ''
          export PS1="[dev] $PS1"

          [[ -f .env ]] && source .env
        '';
      };
    });
}
