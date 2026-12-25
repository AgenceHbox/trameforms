/**
 * Editor side of the "Trameforms form" block. The preview is rendered by PHP, like the public page:
 * a single place validates the identifier and builds the frame.
 */
( function ( wp ) {
	'use strict';

	var el = wp.element.createElement;
	var useState = wp.element.useState;
	var __ = wp.i18n.__;
	var components = wp.components;
	var blockEditor = wp.blockEditor;

	// The identifier is only applied on submit, so that the field stays in place while typing.
	function SlugForm( props ) {
		var state = useState( '' );
		return el(
			components.Placeholder,
			{
				icon: 'feedback',
				label: __( 'Trameforms form', 'trameforms' ),
				instructions: __( 'Enter the identifier of a published form: the last part of its address.', 'trameforms' ),
			},
			el(
				'form',
				{
					onSubmit: function ( event ) {
						event.preventDefault();
						props.onSubmit( state[ 0 ].trim() );
					},
				},
				el( components.TextControl, {
					__nextHasNoMarginBottom: true,
					__next40pxDefaultSize: true,
					label: __( 'Form identifier', 'trameforms' ),
					placeholder: 'contact',
					value: state[ 0 ],
					onChange: state[ 1 ],
				} ),
				el(
					components.Button,
					{ variant: 'primary', type: 'submit', disabled: ! state[ 0 ].trim(), style: { marginTop: '8px' } },
					__( 'Display the form', 'trameforms' )
				)
			)
		);
	}

	function Edit( props ) {
		var attributes = props.attributes;
		var setAttributes = props.setAttributes;

		function field( name, options ) {
			return el(
				components.TextControl,
				Object.assign(
					{
						__nextHasNoMarginBottom: true,
						__next40pxDefaultSize: true,
						value: attributes[ name ],
						onChange: function ( value ) {
							var change = {};
							change[ name ] = value;
							setAttributes( change );
						},
					},
					options
				)
			);
		}

		return el(
			'div',
			blockEditor.useBlockProps(),
			el(
				blockEditor.InspectorControls,
				null,
				el(
					components.PanelBody,
					{ title: __( 'Form', 'trameforms' ) },
					field( 'slug', { label: __( 'Form identifier', 'trameforms' ) } ),
					field( 'title', {
						label: __( 'Title for screen readers', 'trameforms' ),
						help: __( 'Describes the form to people who cannot see it.', 'trameforms' ),
					} ),
					field( 'height', {
						label: __( 'Initial height (pixels)', 'trameforms' ),
						help: __( 'The height then adjusts to the form.', 'trameforms' ),
						type: 'number',
						min: 100,
						max: 5000,
						onChange: function ( value ) {
							setAttributes( { height: parseInt( value, 10 ) || 600 } );
						},
					} )
				)
			),
			attributes.slug
				? el(
						components.Disabled,
						null,
						el( wp.serverSideRender, {
							block: 'trameforms/form',
							attributes: { slug: attributes.slug, title: attributes.title, height: attributes.height },
						} )
				  )
				: el( SlugForm, {
						onSubmit: function ( slug ) {
							setAttributes( { slug: slug } );
						},
				  } )
		);
	}

	wp.blocks.registerBlockType( 'trameforms/form', {
		edit: Edit,
		save: function () {
			return null;
		},
	} );
} )( window.wp );
