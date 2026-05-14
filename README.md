# 刘看山圆桌实验室交付包

本仓库保存公开提交用交付材料。

## 内容

- `liu-kanshan-roundtable-source-code/`：脱敏后的项目源码。
- `liu-kanshan-roundtable-project-icon.png`：项目广场发布用 ICON，1024x1024 PNG。

## 运行

```powershell
cd liu-kanshan-roundtable-source-code
npm ci
npm run typecheck
npm run build
```

环境变量示例见 `liu-kanshan-roundtable-source-code/.env.example`。仓库不包含凭证值、token 或部署脚本。
