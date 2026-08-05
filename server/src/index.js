import { app } from './app.js';

const PORT = process.env.PORT || 3001;

app.listen(PORT, () => {
  console.log(`🚀 导航站后端已启动: http://localhost:${PORT}`);
});
