# Night House

**Night House** é um jogo original de terror 3D em primeira pessoa que roda diretamente no navegador. O jogador desperta em uma casa abandonada de dois andares, precisa restaurar a energia, encontrar a chave principal e escapar enquanto um assassino mascarado reage à visão e aos sons produzidos.

O projeto busca a tensão de jogos de perseguição e fuga, mas usa cenário, personagem, narrativa, arte procedural e sistemas próprios. Todo o visual inicial é criado com geometrias low-poly e materiais do Three.js; não há modelos, texturas, músicas ou sons copiados de outros jogos.

## Links oficiais

- **Jogar:** [night-house-game.vercel.app](https://night-house-game.vercel.app)
- **Código-fonte:** [github.com/hamadvitor0-cell/night-house-game](https://github.com/hamadvitor0-cell/night-house-game)
- **Branch de produção:** `main`
- **Deploy:** Vercel Production, com atualização automática a cada push em `main`

## Estado do projeto

- Jogo 3D completo em uma página, sem React ou frameworks de interface.
- Casa low-poly de dois andares, escada funcional, portas, móveis e esconderijos.
- Jogador em primeira pessoa com caminhada, corrida, agachamento, lanterna e inventário.
- Assassino com patrulha, audição, visão, perseguição, busca e recuperação anti-travamento.
- Sequência completa de fuga, itens aleatórios, objetivos opcionais, vitória e game over.
- Efeito VHS por shader e camadas CSS, com intensidade configurável.
- Áudio procedural via Web Audio API; o jogo não depende de downloads frágeis.
- Configurações, continuação e melhores tempos persistidos em `localStorage`.

## Tecnologias

- HTML5 e CSS3
- JavaScript moderno com ES Modules
- [Three.js](https://threejs.org/)
- [Vite](https://vite.dev/)
- Web Audio API
- Pointer Lock API
- LocalStorage

## Controles

| Ação | Controle |
| --- | --- |
| Mover | `W`, `A`, `S`, `D` |
| Olhar | Mouse |
| Correr | `Shift` |
| Agachar | `Ctrl` ou `C` |
| Interagir / sair do esconderijo | `E` |
| Ligar ou desligar lanterna | `F` |
| Mostrar objetivos | `Tab` |
| Selecionar inventário | `1` a `4` |
| Descartar item selecionado | `Q` |
| Pausar | `Esc` |
| Capturar o mouse | Clique no jogo |

Fones de ouvido são recomendados: correr, abrir portas e ligar o gerador altera de verdade o comportamento do inimigo.

## Instalação

Requer Node.js 20.19 ou superior.

```bash
npm install
npm run dev
```

O Vite exibirá o endereço local. Abra-o em um navegador desktop moderno e clique na tela para capturar o mouse.

Outros comandos:

```bash
npm run check    # valida estrutura, sintaxe e caminhos inseguros
npm run build    # gera a versão de produção em dist/
npm run preview  # serve a build localmente
```

## Objetivo principal

1. Encontrar a chave da sala de energia.
2. Encontrar o fusível.
3. Instalar o fusível no quadro.
4. Ligar o gerador — e sobreviver ao barulho.
5. Encontrar a chave principal.
6. Destrancar e abrir a porta da frente.
7. Cruzar a saída.

Uma fita VHS, uma fotografia e uma página de diário formam os objetivos opcionais. Os itens mudam de posição a cada nova partida.

## Estrutura

```text
index.html
src/
├── main.js                 # entrada da aplicação
├── config.js               # valores ajustáveis do jogo
├── core/                   # orquestração, loop, entrada, áudio e salvamento
├── player/                 # movimento, câmera e interação
├── enemy/                  # assassino, sentidos, estados e navegação
├── world/                  # casa, andares, portas, escada e colisões
├── gameplay/               # objetivos, inventário, ruído e dificuldade
├── effects/                # shader e pós-processamento VHS
└── ui/                     # HUD, menus e telas de resultado
public/
├── audio/                  # sons locais opcionais
├── models/                 # GLB/GLTF opcionais
└── textures/               # texturas locais opcionais
```

## Ajustes e expansão

### Dificuldade e parâmetros

Velocidades, alcance dos sentidos, bateria, distância de captura, intensidades de ruído e multiplicadores de dificuldade ficam em `src/config.js`. Altere os valores em `GAME_CONFIG` e execute `npm run build` para validar.

### Locais aleatórios dos itens

Os pontos válidos são definidos pela casa em `src/world/House.js`. Cada entrada possui identificador, posição, andar e indicação de ponto fácil. O gerenciador central sorteia locais sem repetição ao iniciar uma nova noite.

### Waypoints do assassino

Os nós de navegação ficam junto à planta em `src/world/House.js` e são carregados por `src/enemy/NavigationGraph.js`. Cada nó inclui `id`, posição, andar, conexões e tipo de área. Mantenha conexões bidirecionais e inclua nós intermediários ao alterar corredores ou a escada.

### Modelos GLB/GLTF

1. Coloque o arquivo otimizado em `public/models/`.
2. Carregue `/models/arquivo.glb` por `GLTFLoader` no `AssetManager`.
3. Preserve uma caixa de colisão simples, em vez de usar toda a malha visual.
4. Comprima texturas e teste as três qualidades gráficas.

### Sons reais

1. Coloque MP3 ou OGG compactos em `public/audio/`.
2. Carregue por caminhos de raiz, por exemplo `/audio/door-open.ogg`.
3. Conecte o `AudioBufferSourceNode` ao barramento correto de `AudioManager`.
4. Registre autoria e licença na seção de créditos.

## Build e publicação na Vercel

O Vite é detectado automaticamente pela Vercel:

- Install command: `npm install`
- Build command: `npm run build`
- Output directory: `dist`
- Framework preset: Vite

Publicação manual:

```bash
npm install
npm run check
npm run build
npx vercel
npx vercel --prod
```

Este repositório já está conectado ao projeto `night-house-game` na Vercel. Pushes em `main` geram deployments de produção e outras branches podem gerar previews. Nenhuma variável de ambiente da aplicação é necessária nesta versão. Para conectar outro projeto, remova apenas a pasta local ignorada `.vercel/` e execute `npx vercel link` novamente.

Para trocar domínio, abra **Project Settings → Domains** na Vercel, adicione o domínio e siga os registros DNS mostrados. Não fixe o domínio no código: os assets usam caminhos compatíveis com Vite/Vercel.

### Erros comuns de build

- **Node incompatível:** use Node 20.19+ conforme `package.json`.
- **Import não encontrado:** confira maiúsculas/minúsculas; a Vercel executa em filesystem sensível a caixa.
- **Asset 404:** arquivos de `public/` começam em `/`, como `/audio/som.ogg`.
- **Tela vazia:** rode `npm run check`, confira o console e teste `npm run preview`.
- **Pointer Lock bloqueado:** o navegador exige clique explícito e HTTPS fora de `localhost`.

## Privacidade e segurança

O jogo é inteiramente cliente e não coleta dados. Configurações e recordes ficam somente no navegador. Não existem chaves de API ou segredos no bundle. Arquivos `.env`, `.vercel/`, builds e dependências são ignorados pelo Git.

## Créditos e licença

Código e arte procedural originais do projeto Night House. Engine 3D: Three.js. Ferramentas: Vite e Web Audio API. Não há assets externos na versão inicial.

Distribuído sob a licença MIT; consulte [LICENSE](LICENSE).
