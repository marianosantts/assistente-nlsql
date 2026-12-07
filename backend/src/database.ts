import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import dotenv from "dotenv";

dotenv.config();

const configuredPath = process.env.DATABASE_PATH ?? "./data/assistente-nlsql.db";
export const databasePath = path.resolve(process.cwd(), configuredPath);
fs.mkdirSync(path.dirname(databasePath), { recursive: true });

export const db = new Database(databasePath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS TB_CLIENTES (
    id_cliente INTEGER PRIMARY KEY,
    nm_razao TEXT NOT NULL,
    regiao TEXT NOT NULL,
    nr_cpf TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS TB_PRODUTOS (
    id_produto INTEGER PRIMARY KEY,
    nome_produto TEXT NOT NULL,
    categoria TEXT NOT NULL,
    preco_unitario REAL NOT NULL,
    estoque INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS TB_PEDIDOS (
    id_pedido INTEGER PRIMARY KEY,
    id_cliente INTEGER NOT NULL REFERENCES TB_CLIENTES(id_cliente),
    dt_pedido TEXT NOT NULL,
    vl_bruto REAL NOT NULL,
    vl_liquido REAL NOT NULL,
    status TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS HISTORICO_CONSULTA (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pergunta_nl TEXT NOT NULL,
    sql_gerado TEXT NOT NULL DEFAULT '',
    explicacao_pt TEXT NOT NULL DEFAULT '',
    tempo_ms INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL,
    usuario TEXT NOT NULL DEFAULT 'Não identificado',
    criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS CONSULTA_FAVORITA (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    titulo TEXT NOT NULL,
    pergunta_nl TEXT NOT NULL,
    sql_gerado TEXT NOT NULL,
    criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS AVALIACAO_RESPOSTA (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    id_historico INTEGER NOT NULL UNIQUE REFERENCES HISTORICO_CONSULTA(id),
    util INTEGER NOT NULL CHECK (util IN (0, 1)),
    comentario TEXT NOT NULL DEFAULT '' CHECK (length(comentario) <= 300),
    criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`);

const historyColumns = db.pragma("table_info(HISTORICO_CONSULTA)") as Array<{ name: string }>;
if (!historyColumns.some((column) => column.name === "usuario")) {
  db.exec(
    "ALTER TABLE HISTORICO_CONSULTA ADD COLUMN usuario TEXT NOT NULL DEFAULT 'Não identificado'",
  );
}
db.exec(`
  UPDATE HISTORICO_CONSULTA
  SET usuario = 'Não identificado'
  WHERE usuario IS NULL OR trim(usuario) = ''
`);

const seed = db.transaction(() => {
  const insertClient = db.prepare(`
    INSERT OR IGNORE INTO TB_CLIENTES (id_cliente, nm_razao, regiao, nr_cpf)
    VALUES (@id_cliente, @nm_razao, @regiao, @nr_cpf)
  `);
  const clients = [
    ["Ana Souza Comércio", "Sudeste", "12345678901"],
    ["Mercado Bom Preço Ltda.", "Sul", "23456789012"],
    ["Carlos Pereira", "Nordeste", "34567890123"],
    ["Nova Era Tecnologia", "Centro-Oeste", "45678901234"],
    ["Padaria Pão Quente", "Sudeste", "56789012345"],
    ["Mariana Costa", "Norte", "67890123456"],
    ["Distribuidora União", "Sul", "78901234567"],
    ["Oficina São Jorge", "Nordeste", "89012345678"],
    ["Livraria Horizonte", "Sudeste", "90123456789"],
    ["Rafael Oliveira", "Centro-Oeste", "01234567890"],
    ["Clínica Vida Plena", "Norte", "11223344556"],
    ["Restaurante Sabor Caseiro", "Sul", "22334455667"],
    ["Construtora Alvorada", "Nordeste", "33445566778"],
    ["Estúdio Criativo", "Sudeste", "44556677889"],
    ["Agropecuária Campo Verde", "Centro-Oeste", "55667788990"],
    ["Floricultura Primavera", "Norte", "66778899001"],
    ["Auto Peças Central", "Sul", "77889900112"],
    ["Papelaria Estudantil", "Nordeste", "88990011223"],
  ];

  clients.forEach(([nm_razao, regiao, nr_cpf], index) => {
    insertClient.run({ id_cliente: index + 1, nm_razao, regiao, nr_cpf });
  });

  const insertProduct = db.prepare(`
    INSERT OR IGNORE INTO TB_PRODUTOS
      (id_produto, nome_produto, categoria, preco_unitario, estoque)
    VALUES (@id_produto, @nome_produto, @categoria, @preco_unitario, @estoque)
  `);
  const products = [
    ["Notebook Pro 14", "Informática", 4299.9, 18],
    ["Mouse sem fio", "Acessórios", 89.9, 120],
    ["Teclado mecânico", "Acessórios", 349.0, 42],
    ["Monitor 27 polegadas", "Informática", 1599.0, 25],
    ["Cadeira ergonômica", "Móveis", 1190.0, 14],
    ["Garrafa térmica 1L", "Casa", 79.9, 65],
    ["Cafeteira elétrica", "Eletrodomésticos", 239.9, 31],
    ["Fone Bluetooth", "Áudio", 299.0, 48],
    ["Mochila executiva", "Acessórios", 189.9, 37],
    ["Webcam Full HD", "Informática", 219.0, 53],
    ["Luminária de mesa", "Casa", 115.5, 28],
    ["Impressora multifuncional", "Informática", 899.0, 11],
    ["Caixa de som portátil", "Áudio", 179.0, 46],
    ["Suporte para notebook", "Acessórios", 99.0, 72],
    ["Filtro de linha", "Eletrônicos", 54.9, 90],
    ["Tablet 10 polegadas", "Informática", 1899.0, 16],
    ["Microfone USB", "Áudio", 429.0, 19],
    ["HD externo 1TB", "Informática", 379.9, 33],
  ];

  products.forEach(([nome_produto, categoria, preco_unitario, estoque], index) => {
    insertProduct.run({
      id_produto: index + 1,
      nome_produto,
      categoria,
      preco_unitario,
      estoque,
    });
  });

  const insertOrder = db.prepare(`
    INSERT OR IGNORE INTO TB_PEDIDOS
      (id_pedido, id_cliente, dt_pedido, vl_bruto, vl_liquido, status)
    VALUES (@id_pedido, @id_cliente, @dt_pedido, @vl_bruto, @vl_liquido, @status)
  `);
  const statuses = ["Entregue", "Processando", "Enviado", "Cancelado", "Entregue"];
  for (let index = 0; index < 20; index += 1) {
    const gross = 180 + index * 137.45;
    const discount = index % 3 === 0 ? 0.1 : 0;
    const day = String((index % 28) + 1).padStart(2, "0");
    insertOrder.run({
      id_pedido: index + 1,
      id_cliente: (index % clients.length) + 1,
      dt_pedido: `2025-${String((index % 12) + 1).padStart(2, "0")}-${day}`,
      vl_bruto: Number(gross.toFixed(2)),
      vl_liquido: Number((gross * (1 - discount)).toFixed(2)),
      status: statuses[index % statuses.length],
    });
  }
});

seed();

export const queryDb = new Database(databasePath, {
  readonly: true,
  fileMustExist: true,
});
queryDb.pragma("query_only = ON");
