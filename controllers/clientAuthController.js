const authController = require("./authController");

exports.setupPassword = authController.setupPassword;
exports.login = authController.login;
exports.getMe = authController.getMe;
exports.logout = authController.logout;
