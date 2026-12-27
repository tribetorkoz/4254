import express from 'express';
import path from 'path';
import fs from 'fs';
import { ZipArchive } from 'archiver';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.use(express.json());

  // Stream a complete downloadable ZIP archive of the project (including GLB assets)
  app.get('/api/download-zip', (_req, res) => {
    const archive = new ZipArchive({ zlib: { level: 5 } });

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="vanguard-tactical-range.zip"');

    archive.on('error', (err: Error) => {
      console.error('ZIP archive error:', err);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Failed to create project zip' });
      } else {
        res.end();
      }
    });

    archive.pipe(res);

    const rootDir = __dirname;
    const includeFiles = [
      'package.json',
      'tsconfig.json',
      'vite.config.ts',
      'index.html',
      'metadata.json',
      'server.ts',
      '.env.example',
      'README.md',
    ];

    for (const file of includeFiles) {
      const fullPath = path.join(rootDir, file);
      if (fs.existsSync(fullPath)) {
        archive.file(fullPath, { name: `vanguard-tactical-range/${file}` });
      }
    }

    const srcDir = path.join(rootDir, 'src');
    if (fs.existsSync(srcDir)) {
      archive.directory(srcDir, 'vanguard-tactical-range/src');
    }

    const publicDir = path.join(rootDir, 'public');
    if (fs.existsSync(publicDir)) {
      archive.directory(publicDir, 'vanguard-tactical-range/public');
    }

    archive.finalize();
  });

  app.get('/api/assets-info', (_req, res) => {
    const modelsDir = path.join(__dirname, 'public', 'models');
    const assets: Array<{ name: string; sizeMB: number }> = [];
    if (fs.existsSync(modelsDir)) {
      for (const name of fs.readdirSync(modelsDir)) {
        const stat = fs.statSync(path.join(modelsDir, name));
        if (stat.isFile()) {
          assets.push({ name, sizeMB: Number((stat.size / 1_048_576).toFixed(2)) });
        }
      }
    }
    res.json({ assets });
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Vanguard Tactical Range server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server boot failed:', err);
  process.exit(1);
});
