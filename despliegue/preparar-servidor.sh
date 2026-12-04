#!/usr/bin/env bash
# Fase 1: prepara un Ubuntu recién creado para el sistema. Se puede correr más de una vez.
# Uso en el servidor: sudo bash preparar-servidor.sh
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "Ejecuta con sudo." >&2
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive
usuario="${SUDO_USER:-ubuntu}"

echo "== Paquetes del sistema"
apt-get update -q
apt-get upgrade -y -q
apt-get install -y -q ca-certificates curl

echo "== Zona horaria"
timedatectl set-timezone America/Tijuana

echo "== Swap de 2 GiB"
if ! swapon --show | grep -q /swapfile; then
  if [ ! -f /swapfile ]; then
    fallocate -l 2G /swapfile
    chmod 600 /swapfile
    mkswap /swapfile
  fi
  swapon /swapfile
fi
grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
# Usar el swap solo como respaldo: la memoria física primero.
echo 'vm.swappiness=10' > /etc/sysctl.d/99-swap.conf
sysctl -q -p /etc/sysctl.d/99-swap.conf

echo "== Quitar lo que no se usa en un servidor"
apt-get purge -y -q fwupd || true
apt-get autoremove -y -q

echo "== Docker (repositorio oficial)"
if ! command -v docker >/dev/null; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  . /etc/os-release
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -q
  apt-get install -y -q docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
# Limitar el tamaño de los logs de los contenedores para no llenar el disco.
if [ ! -f /etc/docker/daemon.json ]; then
  cat > /etc/docker/daemon.json <<'JSON'
{
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "3" }
}
JSON
  systemctl restart docker
fi
usermod -aG docker "$usuario"
systemctl enable --now docker

echo "== Listo"
docker --version
docker compose version
swapon --show
free -m
[ -f /var/run/reboot-required ] && echo "AVISO: el sistema pide reiniciar (sudo reboot)." || true
