-- CodeEnvPreset：右侧 IDE 的环境模板
CREATE TABLE "CodeEnvPreset" (
  "id" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "language" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "runtimeMode" TEXT NOT NULL DEFAULT 'server-sandbox',
  "starterFiles" JSONB NOT NULL DEFAULT '[]',
  "dependencies" JSONB NOT NULL DEFAULT '[]',
  "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "topicHints" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "iconEmoji" TEXT,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "builtin" BOOLEAN NOT NULL DEFAULT false,
  "orderIndex" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "CodeEnvPreset_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CodeEnvPreset_slug_key" ON "CodeEnvPreset"("slug");
CREATE INDEX "CodeEnvPreset_language_idx" ON "CodeEnvPreset"("language");
CREATE INDEX "CodeEnvPreset_enabled_orderIndex_idx" ON "CodeEnvPreset"("enabled", "orderIndex");

-- 预填 6 套常用环境
INSERT INTO "CodeEnvPreset" ("id","slug","name","language","description","runtimeMode","starterFiles","dependencies","tags","topicHints","iconEmoji","builtin","orderIndex","createdAt","updatedAt") VALUES
  ('cep_py_basic','python-basic','Python · 基础脚本','python','解释器 + 标准库，适合学算法、数据结构、刷题','browser-pyodide','[{"filename":"main.py","content":"# Python 基础环境\n# 在这里写你的代码\n\ndef main():\n    print(\"Hello, Kapibala!\")\n\nif __name__ == \"__main__\":\n    main()\n"}]','[]',ARRAY['python','script','algorithm']::TEXT[],ARRAY['Python','算法','数据结构','刷题','脚本']::TEXT[],'🐍',true,10,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
  ('cep_py_data','python-data','Python · 数据分析','python','含 numpy / pandas 元数据（Pyodide 实际可用）','browser-pyodide','[{"filename":"main.py","content":"# 数据分析环境\nimport numpy as np\nimport pandas as pd\n\ndf = pd.DataFrame({\"x\": [1,2,3,4], \"y\": [10,20,30,40]})\nprint(df.describe())\n"}]','[{"name":"numpy","version":"*"},{"name":"pandas","version":"*"}]',ARRAY['python','data-science','pandas','numpy']::TEXT[],ARRAY['数据分析','pandas','numpy','机器学习','统计']::TEXT[],'📊',true,20,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
  ('cep_js_browser','js-browser','JavaScript · 浏览器','javascript','iframe 沙箱执行，支持 DOM + console','browser-iframe-js','[{"filename":"index.js","content":"// JavaScript 浏览器环境\n// console.log 会显示在右侧输出区\n\nfunction greet(name) {\n  return `Hello, ${name}!`\n}\n\nconsole.log(greet(\"Kapibala\"))\n"}]','[]',ARRAY['javascript','browser','dom']::TEXT[],ARRAY['JavaScript','前端','浏览器','DOM','ES6']::TEXT[],'🟨',true,30,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
  ('cep_html_playground','html-playground','HTML+CSS+JS · 网页','html','HTML/CSS/JS 三件套，所见即所得预览','browser-iframe-js','[{"filename":"index.html","content":"<!DOCTYPE html>\n<html lang=\"zh-CN\">\n<head>\n  <meta charset=\"UTF-8\">\n  <title>Hello Kapibala</title>\n  <style>\n    body { font-family: sans-serif; padding: 20px; }\n    h1 { color: #d4844a; }\n  </style>\n</head>\n<body>\n  <h1>Hello, Kapibala!</h1>\n  <button onclick=\"alert(''you clicked!'')\">Click me</button>\n  <script>\n    console.log(''Page loaded'')\n  </script>\n</body>\n</html>\n"}]','[]',ARRAY['html','css','javascript','frontend','web']::TEXT[],ARRAY['HTML','CSS','网页','前端','样式']::TEXT[],'🌐',true,40,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
  ('cep_sql_basic','sql-sqlite','SQL · SQLite','sql','sql.js 在浏览器内运行 SQLite（需后端沙箱占位时降级展示）','server-sandbox','[{"filename":"query.sql","content":"-- SQLite 查询\nCREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, age INTEGER);\nINSERT INTO users (name, age) VALUES (''Alice'', 28), (''Bob'', 32);\nSELECT * FROM users WHERE age > 25;\n"}]','[]',ARRAY['sql','sqlite','database']::TEXT[],ARRAY['SQL','数据库','查询','SQLite','关系型']::TEXT[],'🗄️',true,50,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
  ('cep_cpp_basic','cpp-basic','C++ · 系统编程','cpp','需要后端沙箱真实编译；未配置时仅 AI 静态分析','server-sandbox','[{"filename":"main.cpp","content":"// C++ 基础环境\n#include <iostream>\n#include <vector>\n#include <algorithm>\nusing namespace std;\n\nint main() {\n    vector<int> v = {4, 2, 5, 1, 3};\n    sort(v.begin(), v.end());\n    for (int x : v) cout << x << '' '';\n    cout << endl;\n    return 0;\n}\n"}]','[]',ARRAY['cpp','c++','system','compile']::TEXT[],ARRAY['C++','系统编程','算法','STL','编译']::TEXT[],'⚙️',true,60,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);
