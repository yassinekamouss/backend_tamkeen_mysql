const { DataTypes } = require("sequelize");
const { sequelize } = require("../config/db");

function slugify(text) {
  return String(text)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)+/g, "")
    .slice(0, 120);
}

const News = sequelize.define(
  "News",
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },

    // --------------------------
    // TITLE (JSON)
    // --------------------------
    title: {
      type: DataTypes.JSON,
      allowNull: false,
      get() {
        const raw = this.getDataValue("title");
        return typeof raw === "string" ? JSON.parse(raw) : raw;
      },
      set(value) {
        // Toujours stocker du JSON valide
        this.setDataValue("title", typeof value === "string" ? JSON.parse(value) : value);
      },
    },

    // --------------------------
    // EXCERPT (JSON)
    // --------------------------
    excerpt: {
      type: DataTypes.JSON,
      allowNull: false,
      get() {
        const raw = this.getDataValue("excerpt");
        return typeof raw === "string" ? JSON.parse(raw) : raw;
      },
      set(value) {
        this.setDataValue("excerpt", typeof value === "string" ? JSON.parse(value) : value);
      },
    },

    // --------------------------
    // CONTENT (JSON)
    // --------------------------
    content: {
      type: DataTypes.JSON,
      allowNull: false,
      get() {
        const raw = this.getDataValue("content");
        return typeof raw === "string" ? JSON.parse(raw) : raw;
      },
      set(value) {
        this.setDataValue("content", typeof value === "string" ? JSON.parse(value) : value);
      },
    },

    // --------------------------
    // IMAGE
    // --------------------------
    image: { type: DataTypes.STRING(500), allowNull: false, defaultValue: "" },

    // --------------------------
    // CATEGORY (JSON)
    // --------------------------
    category: {
      type: DataTypes.JSON,
      allowNull: false,
      get() {
        const raw = this.getDataValue("category");
        return typeof raw === "string" ? JSON.parse(raw) : raw;
      },
      set(value) {
        this.setDataValue("category", typeof value === "string" ? JSON.parse(value) : value);
      },
    },

    author: { type: DataTypes.STRING(100), allowNull: false },

    featured: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },

    externalUrl: {
      type: DataTypes.STRING(500),
      allowNull: false,
      defaultValue: "",
    },

    publishedAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },

    slug: { type: DataTypes.STRING(150), allowNull: true, unique: true },

    published: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
  },
  {
    tableName: "news",
    timestamps: true,
    indexes: [
      { fields: ["category"] },
      { fields: ["featured"] },
      { fields: ["publishedAt"] },
      { unique: true, fields: ["slug"] },
    ],
    hooks: {
      beforeValidate: (news) => {
        if (!news.slug && news.title) {
          news.slug = slugify(news.title.fr || news.title.ar || "");
        }
      },
    },
  }
);

module.exports = News;
