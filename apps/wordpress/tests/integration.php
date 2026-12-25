<?php
/**
 * Contrôles du plugin dans un vrai WordPress jetable (lancés par run.sh via `wp eval-file`).
 */

$failures = 0;
$check    = function ( $label, $condition ) use ( &$failures ) {
	echo ( $condition ? 'PASS  ' : 'FAIL  ' ) . $label . "\n";
	$failures += $condition ? 0 : 1;
};

$admin = get_users( array( 'role' => 'administrator', 'number' => 1 ) )[0]->ID;
$set   = function ( $url ) {
	update_option( TRAMEFORMS_OPTION, $url );
};

// Adresse de l'instance.
$addresses = array(
	'https://forms.example.com'                 => 'https://forms.example.com',
	' https://Forms.Example.com/admin?x=1#y '   => 'https://forms.example.com',
	'https://forms.example.com:8443/'           => 'https://forms.example.com:8443',
	'http://localhost:3000'                     => 'http://localhost:3000',
	'http://forms.example.com'                  => '',
	'http://localhost.evil.example'             => '',
	'forms.example.com'                         => '',
	'javascript:alert(1)'                       => '',
	'https://user:secret@forms.example.com'     => '',
	'https://forms.example.com"onload="alert(1)' => '',
	''                                          => '',
);
foreach ( $addresses as $input => $expected ) {
	$check( "adresse « $input »", trameforms_normalize_instance_url( $input ) === $expected );
}
$check( 'adresse non textuelle refusée', '' === trameforms_normalize_instance_url( array( 'x' ) ) );

// Réglage : une adresse refusée garde la précédente.
require_once ABSPATH . 'wp-admin/includes/admin.php';
trameforms_register_settings();
$set( 'https://forms.example.com/admin' );
$check( 'réglage réduit à une origine', 'https://forms.example.com' === get_option( TRAMEFORMS_OPTION ) );
$set( 'http://forms.example.com' );
$check( 'adresse refusée : la précédente est gardée', 'https://forms.example.com' === get_option( TRAMEFORMS_OPTION ) );
$check( 'adresse refusée : erreur affichée', 1 === count( get_settings_errors( TRAMEFORMS_OPTION ) ) );
$check( "réglage absent de l'API REST", ! array_key_exists( TRAMEFORMS_OPTION, get_registered_settings() ) || ! get_registered_settings()[ TRAMEFORMS_OPTION ]['show_in_rest'] );

// Shortcode et bloc.
wp_set_current_user( 0 );
$html = do_shortcode( '[trameforms slug="contact" title="Nous « écrire »" height="700"]' );
$check( 'shortcode : adresse du cadre', false !== strpos( $html, 'src="https://forms.example.com/embed/contact"' ) );
$check( 'shortcode : titre et hauteur', false !== strpos( $html, 'title="Nous « écrire »"' ) && false !== strpos( $html, 'height:700px' ) );
$check( 'script de redimensionnement demandé', wp_script_is( 'trameforms-embed', 'enqueued' ) );

$block = do_blocks( '<!-- wp:trameforms/form {"slug":"contact","align":"wide"} /-->' );
$check( 'bloc : adresse du cadre', false !== strpos( $block, 'src="https://forms.example.com/embed/contact"' ) );
$check( 'bloc : enveloppe et alignement', false !== strpos( $block, 'wp-block-trameforms-form' ) && false !== strpos( $block, 'alignwide' ) );
$check( 'bloc : titre par défaut non vide', 1 === preg_match( '/title="[^"]+"/', $block ) );

$evil = trameforms_render_form( array( 'slug' => 'contact', 'title' => '"><script>alert(1)</script>', 'height' => '1;position:fixed' ), 'class="x"' );
$check( 'titre et hauteur échappés', false === strpos( $evil, '<script>alert' ) && false === strpos( $evil, 'position:fixed' ) );

foreach ( array( '', 'Contact', '../admin', 'a b', 'contact/', "contact\n", 'a--b', '"onload="x' ) as $slug ) {
	$check( 'identifiant refusé, rien pour le visiteur : ' . wp_json_encode( $slug ), "contact\n" === $slug
		? false === trameforms_is_valid_slug( $slug )
		: '' === trameforms_render_form( array( 'slug' => $slug ), '' ) );
}

// Configuration absente ou écrite hors de la page de réglages.
remove_all_filters( 'sanitize_option_' . TRAMEFORMS_OPTION );
$set( 'javascript:alert(1)' );
$check( 'option invalide en base : rien pour le visiteur', '' === do_shortcode( '[trameforms slug="contact"]' ) );
delete_option( TRAMEFORMS_OPTION );
$check( 'sans adresse : rien pour le visiteur', '' === do_shortcode( '[trameforms slug="contact"]' ) );
wp_set_current_user( $admin );
$check( 'sans adresse : explication pour le rédacteur', false !== strpos( do_shortcode( '[trameforms slug="contact"]' ), 'trameforms-notice' ) );

// Traductions livrées.
switch_to_locale( 'fr_FR' );
$check( 'traduction française chargée', 'Formulaire en ligne' === __( 'Online form', 'trameforms' ) );
$json = load_script_textdomain( 'trameforms-form-editor-script', 'trameforms', dirname( TRAMEFORMS_FILE ) . '/languages' );
$check( "traduction française de l'éditeur", is_string( $json ) && false !== strpos( $json, 'Afficher le formulaire' ) );

echo 0 === $failures ? "TOUT EST PASS\n" : "$failures ÉCHEC(S)\n";
exit( 0 === $failures ? 0 : 1 );
