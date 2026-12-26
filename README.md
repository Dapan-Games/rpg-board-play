# Entre Mundos

Mesa virtual para auxiliar sessões presenciais ou compartilhadas por tela.

Abra `index.html` em um navegador moderno. Não é necessário instalar dependências ou iniciar um servidor.

- Clique no nome da sessão no topo para criar e alternar sessões, cadastrar mapas e distribuir participantes entre eles. Cada participante fica em um mapa por vez; ao mudar de mapa, aparece próximo ao centro do destino. A iniciativa é compartilhada dentro da sessão.
- Em **Sessões e mapas**, exporte a sessão atual em JSON com seus mapas, imagens, participantes, condições e iniciativa. A importação cria uma nova sessão, sem substituir as existentes.
- Use o botão de mapas na barra lateral para alternar entre os mapas da sessão e o botão de imagem para adicionar ou trocar a imagem do mapa selecionado.
- Use **Adicionar** na barra lateral ou na iniciativa para cadastrar jogadores, NPCs e monstros com imagem opcional. Na lista de cadastrados, adicione ou edite participantes já existentes; ao adicionar alguém que estava em outro mapa, seu token é movido para o mapa atual.
- Use o botão de grade na barra lateral para mostrá-la ou ocultá-la. Com a grade visível, as bordas do mapa mostram letras nas colunas e números nas linhas, começando por A1 no canto superior esquerdo. Quando o zoom é muito baixo, algumas coordenadas são omitidas para evitar sobreposição; amplie para vê-las. O tamanho dos quadrados pode ser ajustado na organização da mesa; a configuração é individual para cada mapa.
- Use o botão de lua para ativar a escuridão no mapa atual. Cada jogador ilumina um círculo de 3 quadrados; no menu do token, selecione **Tocha** para um círculo de 6 quadrados ou **Lanterna** para acrescentar um cone de 6 quadrados voltado para a última direção em que o token foi movido. NPCs e monstros fora da luz ficam invisíveis no mapa, mas continuam aparecendo na iniciativa. A luz é compartilhada entre jogadores, e a grade define a distância mesmo quando está oculta.
- O botão **Configurar paredes de luz** detecta possíveis paredes a partir do normal map estimado pela imagem e mostra a máscara em vermelho. Ajuste a sensibilidade ou desative a detecção automática; use **Adicionar** e **Apagar** para corrigir a máscara arrastando no mapa e depois clique em **Concluir**. As paredes bloqueiam tanto a luz quanto a visibilidade dos tokens. A detecção é aproximada: contraste e textura podem gerar paredes falsas ou deixar passagens abertas. Cada mapa guarda suas próprias configurações e correções.
- Use **Apresentar** para entrar em tela cheia, exibindo o mapa e a iniciativa. Use **Sair da apresentação** ou Esc para voltar.
- Arraste tokens pelo mapa. Clique ou use o botão direito sobre um token para marcar condições, editar, ocultar ou excluir o participante. Ocultar retira o token do mapa e da iniciativa sem apagar seu cadastro; ele pode ser adicionado novamente.
- No menu de um token, use **Morto** para exibi-lo em preto e branco com a marca vermelha **DEAD**. Clique novamente em **Morto** para remover a marca.
- Use **Tokens ocultos** na barra lateral para listar os participantes ocultos da sessão com nomes abreviados. Clique em um para revelá-lo no mapa atual e recolocá-lo na iniciativa. No mapa de origem, ele volta à última posição; nos demais mapas ou quando a origem é desconhecida, aparece perto do centro.
- Na iniciativa, clique em um participante para marcar seu turno, arraste para reordenar e use a seta para avançar.
- Arraste o fundo para navegar, use a roda do mouse para ampliar no ponto desejado ou os botões no canto inferior para controlar o zoom.

A mesa é salva no armazenamento local do navegador, neste dispositivo. Limpar os dados do navegador apaga a mesa. As imagens não são enviadas a um servidor.
