# MCP server

```json
{
  "mcpServers": {
    "xavier": { "command": "npm", "args": ["run", "--silent", "mcp", "--prefix", "/path/to/xavier/services"] }
  }
}
```

Tools: `get_vault`, `get_rules`, `get_decisions`, `get_balances`, `prepare_deposit`, `prepare_withdraw`. No tool can sign or submit. For a passkey wallet the prepare tools return a link that opens the approval screen. For a classic account they return unsigned XDR; the account needs a USDC trustline.
