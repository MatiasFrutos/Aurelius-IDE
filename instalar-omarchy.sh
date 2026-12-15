#!/usr/bin/env bash
# Aurelius IDE: compila e instala en Omarchy (Arch Linux + Hyprland) con un solo comando.
#
# Uso, desde la carpeta del repositorio (por ejemplo, la que clonó GitHub Desktop):
#   ./instalar-omarchy.sh             # instala dependencias, compila, crea el paquete y lo instala
#   ./instalar-omarchy.sh --sin-deps  # no toca pacman ni rustup (ya tenés todo instalado)
#   ./instalar-omarchy.sh --solo-paquete  # crea el .pkg.tar.zst en release/ sin instalarlo
#   ./instalar-omarchy.sh --desinstalar   # quita Aurelius IDE del sistema
#
# Pide la contraseña de sudo solo para pacman. No lo ejecutes como root.
set -euo pipefail

DEPS=1
INSTALL=1

for arg in "$@"; do
  case "$arg" in
    --sin-deps) DEPS=0 ;;
    --solo-paquete) INSTALL=0 ;;
    --desinstalar)
      sudo pacman -R --noconfirm aurelius-ide
      echo "Aurelius IDE desinstalado. Tus ajustes siguen en ~/.config y ~/.local/share."
      exit 0
      ;;
    -h|--help) sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Opción desconocida: $arg (usá --help)" >&2; exit 2 ;;
  esac
done

say() { printf '\n\033[1;38;2;217;119;87m==>\033[0m \033[1m%s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31mError:\033[0m %s\n' "$*" >&2; exit 1; }

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

[ "$(id -u)" -ne 0 ] || die "No lo ejecutes como root ni con sudo. El script pide sudo cuando lo necesita."
command -v pacman >/dev/null 2>&1 || die "Este script es para Arch/Omarchy (no encuentro pacman)."
[ -f package.json ] && [ -d src-tauri ] || die "Ejecutalo desde la carpeta del repositorio Aurelius-IDE."

# --- 1. Dependencias del sistema ---------------------------------------------
if [ "$DEPS" -eq 1 ]; then
  say "Instalando dependencias del sistema (pacman)"
  sudo pacman -S --needed --noconfirm \
    base-devel git pkgconf nodejs npm rustup \
    webkit2gtk-4.1 gtk3 librsvg openssl libappindicator-gtk3 xdotool

  if ! rustc --version >/dev/null 2>&1; then
    say "Configurando Rust estable (rustup)"
    rustup default stable
  fi
fi

for cmd in node npm cargo makepkg; do
  command -v "$cmd" >/dev/null 2>&1 || die "Falta '$cmd'. Ejecutá el script sin --sin-deps."
done

echo "Node $(node --version) · $(cargo --version)"

# --- 2. Compilar, empaquetar e instalar --------------------------------------
# build-pkg.sh compila el frontend y el binario de Rust en modo release y arma
# release/aurelius-ide-<versión>-1-x86_64.pkg.tar.zst (instalable con pacman -U).
ARGS=()
[ "$INSTALL" -eq 1 ] && ARGS+=(--install)
bash "$ROOT/packaging/arch/build-pkg.sh" "${ARGS[@]}"

# --- 3. Atajo de Hyprland (opcional, solo se informa) -------------------------
if [ "$INSTALL" -eq 1 ]; then
  update-desktop-database -q "$HOME/.local/share/applications" 2>/dev/null || true
  say "Aurelius IDE instalado"
  cat <<'MSG'
Abrilo desde el lanzador de Omarchy (Super + Espacio → "Aurelius IDE")
o desde una terminal con:  aurelius-ide

Atajo opcional para Hyprland (agregalo en ~/.config/hypr/bindings.conf):
  bindd = SUPER SHIFT, A, Aurelius IDE, exec, aurelius-ide

Para actualizar: traé los cambios con GitHub Desktop y volvé a ejecutar
  ./instalar-omarchy.sh --sin-deps
MSG
fi
