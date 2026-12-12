# 🏝️ Ilhas

Um projeto interativo web __da região de Florianópolis, construído com Vite e Three.js para renderização de mapas, shaders e visualização 3D.

## 🎨 Visual pixel-art

O mapa combina relevo 3D com uma apresentação retrô em cores planas. O pós-processamento em [`src/utils/pixelShader.js`](./src/utils/pixelShader.js) agrupa os pixels em células de 5 px, quantiza a imagem para uma paleta de seis cores e mantém contornos escuros — sem dithering monocromático de tela inteira.

Para o terreno pixelado, [`src/utils/terrain.js`](./src/utils/terrain.js) gera uma textura procedural com padrões repetíveis de 8 × 8 pixels, usando a elevação para distinguir água profunda e rasa, costa, campos, mata e picos. A textura usa `NearestFilter` para preservar as bordas nítidas sobre a malha 3D. A opção de textura pintada continua disponível quando o terreno não é criado no modo pixelado.

## 🛠️ Verificação

Execute o build de produção antes de carregar a cena 3D:

```bash
npm run build
```

Para reduzir a interferência do build nos arquivos `dist/` existentes, é possível direcionar a saída para uma pasta temporária:

```bash
npm run build -- --outDir /tmp/ilhas-build
```

---

## 🚀 Tecnologias Utilizadas

- **[Node.js](https://nodejs.org/)** — Ambiente de execução JavaScript
- **[Vite](https://vitejs.dev/)** — Build tool rápido e servidor de desenvolvimento
- **[Three.js](https://threejs.org/)** — Biblioteca 3D para WebGL
- **[Git LFS](https://git-lfs.github.com/)** — Gerenciamento de arquivos grandes e ativos 3D

---

## 📋 Pré-requisitos

Certifique-se de ter instalado na sua máquina:

- **Node.js** (versão 18+ recomendada)
- **npm**, **pnpm** ou **yarn**
- **Git** e **Git LFS** (para suporte aos arquivos pesados da pasta `_sources/`)

---

## 🔧 Instalação e Execução

### 1. Clonar o repositório

```bash
git clone [https://github.com/zizipporanne/ilhas.git](https://github.com/zizipporanne/ilhas.git)
cd ilhas
