=== Trameforms ===
Tags: forms, form, contact form, embed, survey
Requires at least: 6.5
Tested up to: 7.2
Requires PHP: 7.4
Stable tag: 0.1.0
License: GPL-2.0-or-later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Embed the forms of your Trameforms instance with a block or a shortcode.

== Description ==

Trameforms is a self-hostable form platform. This plugin displays the published forms of your Trameforms instance in your WordPress pages.

* "Trameforms form" block, with a preview in the editor.
* `[trameforms slug="contact" title="Contact us"]` shortcode.
* The height of the form adjusts automatically.
* One setting: the public address of your instance. No API key, no password.

Forms are created, published and answered on your Trameforms instance. WordPress stores neither the forms nor the answers.

A Trameforms instance is required. The plugin does nothing without one.

== External services ==

This plugin displays pages served by the Trameforms instance whose address you enter in Settings → Trameforms. This may be your own server or a server run by your provider.

When a visitor opens a page that contains a form, their browser loads the form from that instance, in a frame. The instance then receives the technical data of any web request (IP address, browser, address of your site) and, when the visitor sends the form, their answers and files. Your WordPress server itself never contacts the instance, and nothing is loaded until you have entered an address and added a form to a page.

The terms of use and the privacy policy that apply are those of the operator of the instance. Mention this service in the privacy policy of your site.

== Installation ==

1. Install and activate the plugin.
2. In Settings → Trameforms, enter the public address of your instance, for example `https://forms.example.com`.
3. Add the "Trameforms form" block to a page and enter the identifier of a published form: the last part of its address (`contact` for `https://forms.example.com/f/contact`).

If your instance restricts the sites allowed to embed its forms (`EMBED_ALLOWED_ORIGINS`), add the address of your site to that list.

== Frequently Asked Questions ==

= The frame stays empty =

Check that the form is published, then that your site is in the list of allowed origins of the instance (`EMBED_ALLOWED_ORIGINS`).

= Nothing is displayed in the page =

Visitors do not see configuration problems. Open the page while logged in as an author or administrator: an explanation takes the place of the form.

= The height does not adjust =

An optimization plugin may be delaying `assets/embed.js`. Exclude this file from delayed JavaScript. In the meantime the form remains usable, with a scrollbar.

== Changelog ==

= 0.1.0 =
* First version: block, shortcode, instance address setting, French translation.
