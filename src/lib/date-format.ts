// Dates affichées par l'administration et les PDF : toujours à l'heure de Paris. Sans fuseau explicite, le
// serveur (UTC) et le navigateur écrivent deux heures différentes pour la même réponse, et React refuse la
// page (erreur d'hydratation #418).

export const DISPLAY_TIME_ZONE = "Europe/Paris";

export const frenchDateFormat = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("fr-FR", { ...options, timeZone: DISPLAY_TIME_ZONE });
