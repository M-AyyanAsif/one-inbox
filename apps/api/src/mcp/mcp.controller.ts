import { Controller, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../auth/auth.decorators';
import { READ_ONLY_TOOLS } from '../tools';
import { McpRateLimitGuard, McpTokenGuard } from './mcp-token.guard';

@Controller('mcp')
export class McpController {
  @Public()
  @UseGuards(McpRateLimitGuard, McpTokenGuard)
  @Post()
  async handleMcp(@Req() req: Request, @Res() res: Response): Promise<void> {
    const [{ McpServer }, { StreamableHTTPServerTransport }] =
      await Promise.all([
        import('@modelcontextprotocol/sdk/server/mcp.js'),
        import('@modelcontextprotocol/sdk/server/streamableHttp.js'),
      ]);

    const server = new McpServer({
      name: 'one-inbox',
      version: '0.1.0',
    });

    for (const def of Object.values(READ_ONLY_TOOLS)) {
      server.registerTool(
        def.name,
        {
          description: def.description,
          inputSchema: def.inputSchema.shape,
          annotations: {
            readOnlyHint: true,
          },
        },
        async (args: unknown) => {
          try {
            const parsed = def.inputSchema.safeParse(args);
            if (!parsed.success) {
              return {
                isError: true,
                content: [
                  {
                    type: 'text' as const,
                    text: parsed.error.issues
                      .map(
                        (i) => `${i.path.join('.') || 'input'}: ${i.message}`,
                      )
                      .join('; '),
                  },
                ],
              };
            }
            const output = await def.execute(parsed.data as never);
            return {
              content: [
                {
                  type: 'text' as const,
                  text: JSON.stringify(output),
                },
              ],
            };
          } catch (err) {
            const message =
              err instanceof Error ? err.message : 'Tool execution failed';
            return {
              isError: true,
              content: [{ type: 'text' as const, text: message }],
            };
          }
        },
      );
    }

    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    res.on('close', () => {
      void transport.close();
      void server.close();
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: {
            code: -32603,
            message:
              err instanceof Error ? err.message : 'Internal MCP server error',
          },
          id: null,
        });
      }
    }
  }
}
