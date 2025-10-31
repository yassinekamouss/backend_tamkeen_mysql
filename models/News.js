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
    title: { type: DataTypes.STRING(255), allowNull: false },
    excerpt: { type: DataTypes.STRING(1000), allowNull: false },
    content: { type: DataTypes.TEXT, allowNull: false },
    image: { type: DataTypes.STRING(500), allowNull: false, defaultValue: "" },
    category: { type: DataTypes.STRING(100), allowNull: false },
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
          news.slug = slugify(news.title);
        }
      },
    },
  }
);

module.exports = News;
