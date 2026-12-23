# Conectar Claude

1. En el panel: Administradores → Claves MCP → Crear clave. Elige los permisos justos y copia la clave: no se vuelve a mostrar.
2. Guárdala en tu equipo como variable de entorno `OJO_MCP_KEY` (Panel de control → Variables de entorno). No la escribas en archivos del proyecto.

## Claude Code

`.mcp.json` en la carpeta del juego; la clave se lee de la variable, no queda en el archivo:

```json
{
  "mcpServers": {
    "ojo-de-dios": {
      "type": "http",
      "url": "https://apidatabase.zap.cloud/v1/mcp",
      "headers": { "Authorization": "Bearer ${OJO_MCP_KEY}" }
    }
  }
}
```

Compruébalo con `/mcp` dentro de Claude Code.

## Claude para escritorio

Edita `claude_desktop_config.json`. Necesita Node y descarga el puente `mcp-remote` la primera vez:

```json
{
  "mcpServers": {
    "ojo-de-dios": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://apidatabase.zap.cloud/v1/mcp", "--header", "Authorization:${CABECERA}"],
      "env": { "CABECERA": "Bearer PEGA_AQUI_TU_CLAVE" }
    }
  }
}
```

Ese archivo sí guarda la clave en tu equipo: no lo compartas. Si se filtra, revócala en Administradores.

## Terminal del panel

Las órdenes con `/` funcionan sin Claude. Para hablar con Claude guarda tu clave de la API en Mi perfil: queda cifrada en la VPS y el uso se cobra en tu cuenta de Anthropic.
